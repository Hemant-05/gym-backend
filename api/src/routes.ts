import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool, getClient } from './db/pool.js';
import { audit } from './audit.js';
import { requireAuth, requireRole, signToken } from './auth.js';
import { asyncRoute, HttpError } from './errors.js';
import { makeWhatsAppLink, snapshotTotal } from './subscriptions.js';

const router = Router();
const roleSchema = z.enum(['owner', 'receptionist']);
const idSchema = z.coerce.number().int().positive();
const moneySchema = z.number().int().min(0).max(100_000_000);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD dates.');
const passwordSchema = z.string().min(10).max(128).regex(/[A-Za-z]/, 'Password needs a letter.').regex(/[0-9]/, 'Password needs a number.');

function authUser(req: Parameters<typeof requireAuth>[0]) {
  if (!req.user) throw new HttpError(401, 'Authentication is required.');
  return req.user;
}

async function ensureMember(gymId: string, memberId: string, allowArchived = false) {
  const result = await pool.query<{ id: string; archived_at: string | null }>(
    `SELECT id, archived_at FROM members WHERE id = $1 AND gym_id = $2`, [memberId, gymId]
  );
  if (!result.rowCount || (!allowArchived && result.rows[0].archived_at)) throw new HttpError(404, 'Member not found.');
  return result.rows[0];
}

function buildUpdates<T extends Record<string, unknown>>(input: T, allowed: Record<string, string>): { setSql: string; values: unknown[] } {
  const entries = Object.entries(input).filter(([key, value]) => value !== undefined && key in allowed);
  if (!entries.length) throw new HttpError(400, 'No changes were supplied.');
  return {
    setSql: entries.map(([key], index) => `${allowed[key]} = $${index + 1}`).join(', '),
    values: entries.map(([, value]) => value)
  };
}

router.post('/auth/register-owner', asyncRoute(async (req, res) => {
  const data = z.object({
    gymName: z.string().trim().min(2).max(120),
    ownerName: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    password: passwordSchema,
    timezone: z.string().trim().min(3).max(60).default('Asia/Kolkata')
  }).parse(req.body);
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const email = data.email.toLowerCase();
    const exists = await client.query('SELECT 1 FROM staff WHERE lower(email) = $1', [email]);
    if (exists.rowCount) throw new HttpError(409, 'An account already uses this email.');
    const gym = await client.query<{ id: string; name: string }>(
      'INSERT INTO gyms (name, timezone) VALUES ($1, $2) RETURNING id, name', [data.gymName, data.timezone]
    );
    const owner = await client.query<{ id: string; role: 'owner'; name: string }>(
      `INSERT INTO staff (gym_id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, 'owner') RETURNING id, role, name`,
      [gym.rows[0].id, data.ownerName, email, await bcrypt.hash(data.password, 12)]
    );
    const planValues = [['1 month', 1, 60000], ['3 months', 3, 150000], ['6 months', 6, 250000], ['12 months', 12, 450000]];
    for (const [name, duration, price] of planValues) {
      await client.query('INSERT INTO plans (gym_id, name, duration_months, base_price_paise) VALUES ($1, $2, $3, $4)', [gym.rows[0].id, name, duration, price]);
    }
    const packages = [
      ['Only Gym', ['Gym']], ['Gym + Cardio', ['Gym', 'Cardio']], ['Gym + Cardio + MMA', ['Gym', 'Cardio', 'MMA']],
      ['Gym + MMA', ['Gym', 'MMA']], ['Cardio + MMA', ['Cardio', 'MMA']], ['Gym + Zumba', ['Gym', 'Zumba']], ['Zumba + Cardio', ['Zumba', 'Cardio']]
    ];
    for (const [name, services] of packages) {
      await client.query('INSERT INTO service_packages (gym_id, name, services, default_price_paise) VALUES ($1, $2, $3, 0)', [gym.rows[0].id, name, services]);
    }
    await audit(client, gym.rows[0].id, owner.rows[0].id, 'created', 'gym', gym.rows[0].id);
    await client.query('COMMIT');
    const user = { id: owner.rows[0].id, gymId: gym.rows[0].id, role: owner.rows[0].role, name: owner.rows[0].name };
    res.status(201).json({ token: signToken(user), user, gym: gym.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}));

router.post('/auth/login', asyncRoute(async (req, res) => {
  const data = z.object({ email: z.string().trim().email(), password: z.string().min(1).max(128) }).parse(req.body);
  const result = await pool.query<{ id: string; gym_id: string; name: string; role: 'owner' | 'receptionist'; password_hash: string; active: boolean }>(
    'SELECT id, gym_id, name, role, password_hash, active FROM staff WHERE lower(email) = $1', [data.email.toLowerCase()]
  );
  const staff = result.rows[0];
  if (!staff || !staff.active || !(await bcrypt.compare(data.password, staff.password_hash))) {
    throw new HttpError(401, 'Invalid email or password.');
  }
  const user = { id: staff.id, gymId: staff.gym_id, role: staff.role, name: staff.name };
  res.json({ token: signToken(user), user });
}));

router.use(requireAuth);

router.get('/auth/me', asyncRoute(async (req, res) => {
  const user = authUser(req);
  const row = await pool.query('SELECT s.id, s.name, s.email, s.role, g.id AS gym_id, g.name AS gym_name, g.timezone FROM staff s JOIN gyms g ON g.id=s.gym_id WHERE s.id=$1 AND s.active=true', [user.id]);
  if (!row.rowCount) throw new HttpError(401, 'Your account is no longer active.');
  res.json(row.rows[0]);
}));

router.get('/staff', requireRole('owner'), asyncRoute(async (req, res) => {
  const user = authUser(req);
  const result = await pool.query('SELECT id, name, email, role, active, created_at FROM staff WHERE gym_id=$1 ORDER BY created_at', [user.gymId]);
  res.json({ staff: result.rows });
}));

router.post('/staff', requireRole('owner'), asyncRoute(async (req, res) => {
  const user = authUser(req);
  const data = z.object({ name: z.string().trim().min(2).max(100), email: z.string().trim().email(), password: passwordSchema, role: roleSchema.default('receptionist') }).parse(req.body);
  const email = data.email.toLowerCase();
  const duplicate = await pool.query('SELECT 1 FROM staff WHERE lower(email)=$1', [email]);
  if (duplicate.rowCount) throw new HttpError(409, 'An account already uses this email.');
  const added = await pool.query('INSERT INTO staff (gym_id,name,email,password_hash,role) VALUES ($1,$2,$3,$4,$5) RETURNING id,name,email,role,active,created_at', [user.gymId, data.name, email, await bcrypt.hash(data.password, 12), data.role]);
  const client = await getClient();
  try { await audit(client, user.gymId, user.id, 'created', 'staff', added.rows[0].id, { role: data.role }); } finally { client.release(); }
  res.status(201).json(added.rows[0]);
}));

router.patch('/staff/:id', requireRole('owner'), asyncRoute(async (req, res) => {
  const user = authUser(req); const id = idSchema.parse(req.params.id);
  const data = z.object({ name: z.string().trim().min(2).max(100).optional(), role: roleSchema.optional(), active: z.boolean().optional() }).parse(req.body);
  if (String(id) === user.id && data.active === false) throw new HttpError(400, 'You cannot deactivate your own account.');
  const update = buildUpdates(data, { name: 'name', role: 'role', active: 'active' });
  const result = await pool.query(`UPDATE staff SET ${update.setSql}, updated_at=now() WHERE id=$${update.values.length + 1} AND gym_id=$${update.values.length + 2} RETURNING id,name,email,role,active`, [...update.values, id, user.gymId]);
  if (!result.rowCount) throw new HttpError(404, 'Staff account not found.');
  res.json(result.rows[0]);
}));

router.get('/plans', asyncRoute(async (req, res) => {
  const user = authUser(req);
  const result = await pool.query('SELECT id,name,duration_months,base_price_paise,active,created_at,updated_at FROM plans WHERE gym_id=$1 ORDER BY duration_months,name', [user.gymId]);
  res.json({ plans: result.rows });
}));

router.post('/plans', requireRole('owner'), asyncRoute(async (req, res) => {
  const user = authUser(req);
  const data = z.object({ name: z.string().trim().min(2).max(80), durationMonths: z.number().int().min(1).max(60), basePricePaise: moneySchema }).parse(req.body);
  const result = await pool.query('INSERT INTO plans (gym_id,name,duration_months,base_price_paise) VALUES ($1,$2,$3,$4) RETURNING *', [user.gymId, data.name, data.durationMonths, data.basePricePaise]);
  res.status(201).json(result.rows[0]);
}));

router.patch('/plans/:id', requireRole('owner'), asyncRoute(async (req, res) => {
  const user = authUser(req); const id = idSchema.parse(req.params.id);
  const data = z.object({ name: z.string().trim().min(2).max(80).optional(), durationMonths: z.number().int().min(1).max(60).optional(), basePricePaise: moneySchema.optional(), active: z.boolean().optional() }).parse(req.body);
  const update = buildUpdates(data, { name: 'name', durationMonths: 'duration_months', basePricePaise: 'base_price_paise', active: 'active' });
  const result = await pool.query(`UPDATE plans SET ${update.setSql},updated_at=now() WHERE id=$${update.values.length + 1} AND gym_id=$${update.values.length + 2} RETURNING *`, [...update.values, id, user.gymId]);
  if (!result.rowCount) throw new HttpError(404, 'Plan not found.');
  res.json(result.rows[0]);
}));

const packageSchema = z.object({
  name: z.string().trim().min(2).max(100), services: z.array(z.string().trim().min(1).max(50)).min(1).max(10), defaultPricePaise: moneySchema,
  durationPrices: z.array(z.object({ planId: idSchema, pricePaise: moneySchema })).optional()
});

router.get('/service-packages', asyncRoute(async (req, res) => {
  const user = authUser(req);
  const result = await pool.query(`SELECT sp.id,sp.name,sp.services,sp.default_price_paise,sp.active,sp.created_at,sp.updated_at,
    IF(COUNT(pdp.plan_id)=0, JSON_ARRAY(), JSON_ARRAYAGG(JSON_OBJECT('planId', pdp.plan_id, 'pricePaise', pdp.price_paise))) AS duration_prices
    FROM service_packages sp LEFT JOIN package_duration_prices pdp ON pdp.package_id=sp.id
    WHERE sp.gym_id=$1 GROUP BY sp.id ORDER BY sp.name`, [user.gymId]);
  res.json({ packages: result.rows });
}));

async function replaceDurationPrices(gymId: string, packageId: number, prices: { planId: number; pricePaise: number }[]) {
  const planIds = prices.map((price) => price.planId);
  if (new Set(planIds).size !== planIds.length) throw new HttpError(400, 'Each plan may have only one package price.');
  if (planIds.length) {
    const placeholders = planIds.map((_value, index) => `$${index + 2}`).join(',');
    const plans = await pool.query(`SELECT id FROM plans WHERE gym_id=$1 AND id IN (${placeholders})`, [gymId, ...planIds]);
    if (plans.rowCount !== planIds.length) throw new HttpError(400, 'One or more duration plans do not belong to this gym.');
  }
  const client = await getClient();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM package_duration_prices WHERE package_id=$1', [packageId]);
    for (const price of prices) await client.query('INSERT INTO package_duration_prices (package_id,plan_id,price_paise) VALUES ($1,$2,$3)', [packageId, price.planId, price.pricePaise]);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}

router.post('/service-packages', requireRole('owner'), asyncRoute(async (req, res) => {
  const user = authUser(req); const data = packageSchema.parse(req.body);
  const result = await pool.query('INSERT INTO service_packages (gym_id,name,services,default_price_paise) VALUES ($1,$2,$3,$4) RETURNING *', [user.gymId, data.name, data.services, data.defaultPricePaise]);
  if (data.durationPrices) await replaceDurationPrices(user.gymId, result.rows[0].id, data.durationPrices);
  res.status(201).json(result.rows[0]);
}));

router.patch('/service-packages/:id', requireRole('owner'), asyncRoute(async (req, res) => {
  const user = authUser(req); const id = idSchema.parse(req.params.id);
  const data = packageSchema.partial().extend({ active: z.boolean().optional() }).parse(req.body);
  const { durationPrices, ...editable } = data;
  const hasEditableChanges = Object.values(editable).some((value) => value !== undefined);
  const result = hasEditableChanges
    ? await (async () => {
      const update = buildUpdates(editable, { name: 'name', services: 'services', defaultPricePaise: 'default_price_paise', active: 'active' });
      return pool.query(`UPDATE service_packages SET ${update.setSql},updated_at=now() WHERE id=$${update.values.length + 1} AND gym_id=$${update.values.length + 2} RETURNING *`, [...update.values, id, user.gymId]);
    })()
    : await pool.query('SELECT * FROM service_packages WHERE id=$1 AND gym_id=$2', [id, user.gymId]);
  if (!result.rowCount) throw new HttpError(404, 'Service package not found.');
  if (durationPrices !== undefined) await replaceDurationPrices(user.gymId, id, durationPrices);
  res.json(result.rows[0]);
}));

const memberSchema = z.object({
  fullName: z.string().trim().min(2).max(120), phone: z.string().trim().min(7).max(20), email: z.string().trim().email().max(254).nullable().optional(),
  dateOfBirth: dateSchema.nullable().optional(), emergencyContact: z.string().trim().max(120).nullable().optional(), notes: z.string().trim().max(2000).nullable().optional()
});

router.get('/members', asyncRoute(async (req, res) => {
  const user = authUser(req);
  const query = z.object({ search: z.string().trim().max(100).optional(), status: z.enum(['active', 'expiring_soon', 'expired', 'none']).optional(), archived: z.enum(['true', 'false', 'all']).default('false'), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) }).parse(req.query);
  const values: unknown[] = [user.gymId]; let where = 'm.gym_id=$1';
  if (query.archived === 'false') where += ' AND m.archived_at IS NULL';
  if (query.archived === 'true') where += ' AND m.archived_at IS NOT NULL';
  if (query.search) { values.push(`%${query.search}%`); where += ` AND (m.full_name LIKE $${values.length} OR m.phone LIKE $${values.length} OR m.email LIKE $${values.length})`; }
  const statusClause = query.status ? `WHERE membership_status = $${values.push(query.status)}` : '';
  values.push(query.pageSize, (query.page - 1) * query.pageSize);
  const result = await pool.query(`WITH listed AS (
    SELECT m.*, current_subscription.id AS subscription_id, current_subscription.ends_on,
      CASE WHEN current_subscription.id IS NULL THEN 'none'
        WHEN current_subscription.ends_on < CURRENT_DATE THEN 'expired'
        WHEN current_subscription.ends_on <= DATE_ADD(CURDATE(), INTERVAL 5 DAY) THEN 'expiring_soon'
        ELSE 'active' END AS membership_status
    FROM members m
    LEFT JOIN (SELECT id,member_id,gym_id,ends_on,ROW_NUMBER() OVER (PARTITION BY member_id ORDER BY ends_on DESC) AS row_number FROM subscriptions WHERE state='active') current_subscription ON current_subscription.member_id=m.id AND current_subscription.gym_id=m.gym_id AND current_subscription.row_number=1
    WHERE ${where}
  ) SELECT * FROM listed ${statusClause} ORDER BY full_name LIMIT $${values.length - 1} OFFSET $${values.length}`, values);
  res.json({ members: result.rows, page: query.page, pageSize: query.pageSize });
}));

router.post('/members', requireRole('owner', 'receptionist'), asyncRoute(async (req, res) => {
  const user = authUser(req); const data = memberSchema.parse(req.body);
  const result = await pool.query(`INSERT INTO members (gym_id,full_name,phone,email,date_of_birth,emergency_contact,notes)
    VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [user.gymId, data.fullName, data.phone, data.email ?? null, data.dateOfBirth ?? null, data.emergencyContact ?? null, data.notes ?? null]);
  const client = await getClient(); try { await audit(client, user.gymId, user.id, 'created', 'member', result.rows[0].id); } finally { client.release(); }
  res.status(201).json(result.rows[0]);
}));

router.get('/members/:id', asyncRoute(async (req, res) => {
  const user = authUser(req); const id = idSchema.parse(req.params.id);
  const member = await pool.query('SELECT * FROM members WHERE id=$1 AND gym_id=$2', [id, user.gymId]);
  if (!member.rowCount) throw new HttpError(404, 'Member not found.');
  const subscriptions = await pool.query(`SELECT s.*, COALESCE((SELECT SUM(amount_paise) FROM payments p WHERE p.subscription_id=s.id AND p.state != 'refunded'),0) AS paid_paise FROM subscriptions s WHERE s.member_id=$1 AND s.gym_id=$2 ORDER BY s.created_at DESC`, [id, user.gymId]);
  res.json({ member: member.rows[0], subscriptions: subscriptions.rows });
}));

router.patch('/members/:id', requireRole('owner', 'receptionist'), asyncRoute(async (req, res) => {
  const user = authUser(req); const id = idSchema.parse(req.params.id); const data = memberSchema.partial().parse(req.body);
  const update = buildUpdates(data, { fullName: 'full_name', phone: 'phone', email: 'email', dateOfBirth: 'date_of_birth', emergencyContact: 'emergency_contact', notes: 'notes' });
  const result = await pool.query(`UPDATE members SET ${update.setSql},updated_at=now() WHERE id=$${update.values.length + 1} AND gym_id=$${update.values.length + 2} RETURNING *`, [...update.values, id, user.gymId]);
  if (!result.rowCount) throw new HttpError(404, 'Member not found.');
  res.json(result.rows[0]);
}));

router.post('/members/:id/archive', requireRole('owner', 'receptionist'), asyncRoute(async (req, res) => {
  const user = authUser(req); const id = idSchema.parse(req.params.id); const data = z.object({ reason: z.string().trim().min(2).max(500) }).parse(req.body);
  const result = await pool.query('UPDATE members SET archived_at=now(),termination_reason=$1,updated_at=now() WHERE id=$2 AND gym_id=$3 AND archived_at IS NULL RETURNING *', [data.reason, id, user.gymId]);
  if (!result.rowCount) throw new HttpError(404, 'Active member not found.');
  await pool.query(`UPDATE subscriptions SET state='terminated',terminated_at=now(),termination_reason=$1 WHERE member_id=$2 AND gym_id=$3 AND state='active' AND ends_on>=CURRENT_DATE`, [data.reason, id, user.gymId]);
  res.json(result.rows[0]);
}));

const subscriptionSchema = z.object({
  memberId: idSchema, planId: idSchema, packageId: idSchema, startedOn: dateSchema.default(() => new Date().toISOString().slice(0, 10)),
  kind: z.enum(['enrollment', 'renewal']).default('enrollment'),
  initialPayment: z.object({ amountPaise: moneySchema, method: z.enum(['cash', 'upi', 'card', 'bank_transfer', 'other']), reference: z.string().trim().max(200).optional(), notes: z.string().trim().max(1000).optional() }).optional()
});

router.post('/subscriptions', requireRole('owner', 'receptionist'), asyncRoute(async (req, res) => {
  const user = authUser(req); const data = subscriptionSchema.parse(req.body);
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const member = await client.query('SELECT id FROM members WHERE id=$1 AND gym_id=$2 AND archived_at IS NULL FOR UPDATE', [data.memberId, user.gymId]);
    if (!member.rowCount) throw new HttpError(404, 'Active member not found.');
    const pricing = await client.query<{ plan_name: string; duration_months: number; plan_price: number; package_name: string; services: string[]; package_price: number }>(
      `SELECT p.name AS plan_name,p.duration_months,p.base_price_paise AS plan_price,sp.name AS package_name,sp.services,
       COALESCE(pdp.price_paise,sp.default_price_paise) AS package_price
       FROM plans p JOIN service_packages sp ON sp.id=$2 AND sp.gym_id=$3 AND sp.active=true
       LEFT JOIN package_duration_prices pdp ON pdp.package_id=sp.id AND pdp.plan_id=p.id
       WHERE p.id=$1 AND p.gym_id=$3 AND p.active=true`, [data.planId, data.packageId, user.gymId]
    );
    if (!pricing.rowCount) throw new HttpError(400, 'Choose an active plan and service package belonging to this gym.');
    const overlap = await client.query('SELECT 1 FROM subscriptions WHERE member_id=$1 AND gym_id=$2 AND state=\'active\' AND ends_on >= $3 FOR UPDATE', [data.memberId, user.gymId, data.startedOn]);
    if (overlap.rowCount) throw new HttpError(409, 'This member already has an active subscription covering that start date.');
    const p = pricing.rows[0]; const total = snapshotTotal({ planName: p.plan_name, packageName: p.package_name, services: p.services, durationMonths: p.duration_months, planPricePaise: p.plan_price, packagePricePaise: p.package_price });
    if (data.initialPayment && data.initialPayment.amountPaise > total) throw new HttpError(400, 'Initial payment cannot exceed the subscription total.');
    const created = await client.query(`INSERT INTO subscriptions (gym_id,member_id,plan_id,package_id,plan_name_snapshot,package_name_snapshot,services_snapshot,duration_months_snapshot,plan_price_paise_snapshot,package_price_paise_snapshot,total_price_paise_snapshot,started_on,ends_on,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,DATE_SUB(DATE_ADD($12, INTERVAL $8 MONTH), INTERVAL 1 DAY),$13) RETURNING *`, [user.gymId, data.memberId, data.planId, data.packageId, p.plan_name, p.package_name, p.services, p.duration_months, p.plan_price, p.package_price, total, data.startedOn, user.id]);
    if (data.initialPayment) {
      const paymentState = data.initialPayment.amountPaise === total ? 'paid' : data.initialPayment.amountPaise === 0 ? 'unpaid' : 'partial';
      await client.query(`INSERT INTO payments (gym_id,subscription_id,amount_paise,method,state,reference,notes,recorded_by,received_on)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [user.gymId, created.rows[0].id, data.initialPayment.amountPaise, data.initialPayment.method, paymentState, data.initialPayment.reference ?? null, data.initialPayment.notes ?? null, user.id, data.startedOn]);
    }
    await audit(client, user.gymId, user.id, data.kind === 'renewal' ? 'renewed' : 'enrolled', 'subscription', created.rows[0].id, { memberId: data.memberId, totalPricePaise: total });
    await client.query('COMMIT');
    res.status(201).json(created.rows[0]);
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));

router.get('/subscriptions', asyncRoute(async (req, res) => {
  const user = authUser(req); const query = z.object({ status: z.enum(['active', 'expiring_soon', 'expired', 'terminated']).optional(), memberId: idSchema.optional() }).parse(req.query);
  const values: unknown[] = [user.gymId]; let where = 's.gym_id=$1';
  if (query.memberId) { values.push(query.memberId); where += ` AND s.member_id=$${values.length}`; }
  const statusCase = `CASE WHEN s.state='terminated' THEN 'terminated' WHEN s.ends_on<CURRENT_DATE THEN 'expired' WHEN s.ends_on<=CURRENT_DATE+5 THEN 'expiring_soon' ELSE 'active' END`;
  let outer = ''; if (query.status) { values.push(query.status); outer = `WHERE membership_status=$${values.length}`; }
  const result = await pool.query(`WITH listed AS (SELECT s.*,m.full_name,m.phone,${statusCase} AS membership_status, COALESCE((SELECT SUM(amount_paise) FROM payments p WHERE p.subscription_id=s.id AND p.state!='refunded'),0) AS paid_paise FROM subscriptions s JOIN members m ON m.id=s.member_id WHERE ${where}) SELECT * FROM listed ${outer} ORDER BY ends_on ASC`, values);
  res.json({ subscriptions: result.rows });
}));

router.post('/subscriptions/:id/terminate', requireRole('owner', 'receptionist'), asyncRoute(async (req, res) => {
  const user = authUser(req); const id = idSchema.parse(req.params.id); const data = z.object({ reason: z.string().trim().min(2).max(500) }).parse(req.body);
  const result = await pool.query(`UPDATE subscriptions SET state='terminated',terminated_at=now(),termination_reason=$1 WHERE id=$2 AND gym_id=$3 AND state='active' RETURNING *`, [data.reason, id, user.gymId]);
  if (!result.rowCount) throw new HttpError(404, 'Active subscription not found.');
  res.json(result.rows[0]);
}));

router.post('/subscriptions/:id/payments', requireRole('owner', 'receptionist'), asyncRoute(async (req, res) => {
  const user = authUser(req); const id = idSchema.parse(req.params.id);
  const data = z.object({ amountPaise: moneySchema.refine((n) => n > 0, 'Payment must be greater than zero.'), method: z.enum(['cash', 'upi', 'card', 'bank_transfer', 'other']), reference: z.string().trim().max(200).optional(), notes: z.string().trim().max(1000).optional(), receivedOn: dateSchema.optional() }).parse(req.body);
  const subscription = await pool.query<{ total_price_paise_snapshot: number }>('SELECT total_price_paise_snapshot FROM subscriptions WHERE id=$1 AND gym_id=$2', [id, user.gymId]);
  if (!subscription.rowCount) throw new HttpError(404, 'Subscription not found.');
  const alreadyPaid = await pool.query<{ total: number }>(`SELECT COALESCE(SUM(amount_paise),0) AS total FROM payments WHERE subscription_id=$1 AND state!='refunded'`, [id]);
  if (alreadyPaid.rows[0].total + data.amountPaise > subscription.rows[0].total_price_paise_snapshot) throw new HttpError(400, 'Payment exceeds the outstanding balance.');
  const finalAmount = alreadyPaid.rows[0].total + data.amountPaise;
  const state = finalAmount === subscription.rows[0].total_price_paise_snapshot ? 'paid' : 'partial';
  const result = await pool.query(`INSERT INTO payments (gym_id,subscription_id,amount_paise,method,state,reference,notes,received_on,recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [user.gymId, id, data.amountPaise, data.method, state, data.reference ?? null, data.notes ?? null, data.receivedOn ?? new Date().toISOString().slice(0, 10), user.id]);
  res.status(201).json(result.rows[0]);
}));

router.get('/subscriptions/:id/whatsapp-link', asyncRoute(async (req, res) => {
  const user = authUser(req); const id = idSchema.parse(req.params.id);
  const result = await pool.query<{ phone: string; full_name: string; ends_on: string; gym_name: string }>(`SELECT m.phone,m.full_name,DATE_FORMAT(s.ends_on, '%Y-%m-%d') AS ends_on,g.name AS gym_name FROM subscriptions s JOIN members m ON m.id=s.member_id JOIN gyms g ON g.id=s.gym_id WHERE s.id=$1 AND s.gym_id=$2`, [id, user.gymId]);
  if (!result.rowCount) throw new HttpError(404, 'Subscription not found.');
  try { res.json({ url: makeWhatsAppLink(result.rows[0].phone, result.rows[0].full_name, result.rows[0].ends_on, result.rows[0].gym_name) }); } catch (error) { throw new HttpError(400, error instanceof Error ? error.message : 'Could not create WhatsApp link.'); }
}));

router.post('/devices', asyncRoute(async (req, res) => {
  const user = authUser(req); const data = z.object({ fcmToken: z.string().min(20).max(4096), platform: z.enum(['android', 'ios']) }).parse(req.body);
  await pool.query(`INSERT INTO staff_devices (gym_id,staff_id,fcm_token,platform) VALUES ($1,$2,$3,$4) ON DUPLICATE KEY UPDATE gym_id=VALUES(gym_id),staff_id=VALUES(staff_id),platform=VALUES(platform),active=true,last_seen_at=NOW()`, [user.gymId, user.id, data.fcmToken, data.platform]);
  res.status(204).end();
}));

router.get('/dashboard', asyncRoute(async (req, res) => {
  const user = authUser(req);
  const counts = await pool.query(`SELECT
    SUM(membership_status='active') AS active_count,
    SUM(membership_status='expiring_soon') AS expiring_soon_count,
    SUM(membership_status='expired') AS expired_count,
    SUM(membership_status='none') AS no_subscription_count
    FROM (SELECT m.id,CASE WHEN s.id IS NULL THEN 'none' WHEN s.ends_on<CURDATE() THEN 'expired' WHEN s.ends_on<=DATE_ADD(CURDATE(), INTERVAL 5 DAY) THEN 'expiring_soon' ELSE 'active' END AS membership_status FROM members m LEFT JOIN (SELECT id,member_id,ends_on,ROW_NUMBER() OVER (PARTITION BY member_id ORDER BY ends_on DESC) AS row_number FROM subscriptions WHERE state='active') s ON s.member_id=m.id AND s.row_number=1 WHERE m.gym_id=$1 AND m.archived_at IS NULL) statuses`, [user.gymId]);
  const attention = await pool.query(`SELECT s.id,m.full_name,m.phone,DATE_FORMAT(s.ends_on, '%Y-%m-%d') AS ends_on,CASE WHEN s.ends_on<CURDATE() THEN 'expired' ELSE 'expiring_soon' END AS membership_status FROM subscriptions s JOIN members m ON m.id=s.member_id WHERE s.gym_id=$1 AND s.state='active' AND s.ends_on<=DATE_ADD(CURDATE(), INTERVAL 5 DAY) AND m.archived_at IS NULL ORDER BY s.ends_on LIMIT 20`, [user.gymId]);
  res.json({ counts: counts.rows[0], attention: attention.rows });
}));

export default router;
