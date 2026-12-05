import cron from 'node-cron';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { pool } from './db/pool.js';
import { env } from './env.js';

let firebaseReady = false;

function configuredFirebase(): boolean {
  return Boolean(env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY);
}

function initializeFirebase(): boolean {
  if (!configuredFirebase()) return false;
  if (!getApps().length) {
    initializeApp({ credential: cert({ projectId: env.FIREBASE_PROJECT_ID, clientEmail: env.FIREBASE_CLIENT_EMAIL, privateKey: env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n') }) });
  }
  firebaseReady = true;
  return true;
}

type DueSubscription = { id: string; gym_id: string; full_name: string; ends_on: string; notification_type: 'expiring_soon' | 'expired' };

async function claimNotification(item: DueSubscription): Promise<boolean> {
  const claim = await pool.query(`INSERT IGNORE INTO notification_log (gym_id,subscription_id,notification_type,notification_date)
    VALUES ($1,$2,$3,CURDATE())`, [item.gym_id, item.id, item.notification_type]);
  return Boolean(claim.rowCount);
}

async function removeClaim(item: DueSubscription): Promise<void> {
  await pool.query('DELETE FROM notification_log WHERE subscription_id=$1 AND notification_type=$2 AND notification_date=CURDATE()', [item.id, item.notification_type]);
}

export async function sendExpiryReminders(): Promise<{ attempted: number; delivered: number; skipped: number }> {
  if (!initializeFirebase()) {
    console.warn('FCM is not configured; expiry reminders were skipped.');
    return { attempted: 0, delivered: 0, skipped: 0 };
  }
  const due = await pool.query<DueSubscription>(`SELECT s.id,s.gym_id,m.full_name,DATE_FORMAT(s.ends_on, '%Y-%m-%d') AS ends_on,
    CASE WHEN s.ends_on<CURDATE() THEN 'expired' ELSE 'expiring_soon' END AS notification_type
    FROM subscriptions s JOIN members m ON m.id=s.member_id
    WHERE s.state='active' AND m.archived_at IS NULL AND s.ends_on <= DATE_ADD(CURDATE(), INTERVAL 5 DAY)`);
  let attempted = 0; let delivered = 0; let skipped = 0;
  for (const item of due.rows) {
    if (item.notification_type !== 'expired' && item.notification_type !== 'expiring_soon') continue;
    if (!(await claimNotification(item))) { skipped += 1; continue; }
    const devices = await pool.query<{ fcm_token: string }>('SELECT fcm_token FROM staff_devices WHERE gym_id=$1 AND active=true', [item.gym_id]);
    if (!devices.rowCount) { skipped += 1; continue; }
    attempted += 1;
    try {
      const title = item.notification_type === 'expired' ? 'Membership expired' : 'Membership ending soon';
      const body = item.notification_type === 'expired' ? `${item.full_name}'s membership has expired.` : `${item.full_name}'s membership ends on ${item.ends_on}.`;
      const result = await getMessaging().sendEachForMulticast({
        tokens: devices.rows.map((device) => device.fcm_token), notification: { title, body }, data: { subscriptionId: item.id, type: item.notification_type }
      });
      delivered += result.successCount;
      await Promise.all(result.responses.map(async (response, index) => {
        if (!response.success && response.error?.code?.includes('registration-token-not-registered')) {
          await pool.query('UPDATE staff_devices SET active=false WHERE fcm_token=$1', [devices.rows[index].fcm_token]);
        }
      }));
    } catch (error) {
      console.error(`FCM reminder failed for subscription ${item.id}`, error);
      await removeClaim(item); // a failed provider call can be retried in the next scheduled run
    }
  }
  return { attempted, delivered, skipped };
}

export function startReminderScheduler(): void {
  // Daily at 09:00 Asia/Kolkata. notification_log prevents duplicate sends in the same date.
  cron.schedule('0 9 * * *', () => { void sendExpiryReminders(); }, { timezone: 'Asia/Kolkata', noOverlap: true });
  console.info(firebaseReady ? 'FCM expiry reminder schedule started.' : 'Expiry reminder schedule started; FCM delivery waits for credentials.');
}
