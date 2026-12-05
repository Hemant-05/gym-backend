export type PriceSnapshot = {
  planName: string;
  packageName: string;
  services: string[];
  durationMonths: number;
  planPricePaise: number;
  packagePricePaise: number;
};

export function snapshotTotal(snapshot: PriceSnapshot): number {
  return snapshot.planPricePaise + snapshot.packagePricePaise;
}

export function membershipStatus(endsOn: string, state: 'active' | 'terminated', now = new Date()): 'active' | 'expiring_soon' | 'expired' | 'terminated' {
  if (state === 'terminated') return 'terminated';
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const end = new Date(`${endsOn}T00:00:00.000Z`);
  const diffDays = Math.round((end.getTime() - today.getTime()) / 86_400_000);
  if (diffDays < 0) return 'expired';
  if (diffDays <= 5) return 'expiring_soon';
  return 'active';
}

export function makeWhatsAppLink(phone: string, memberName: string, endsOn: string, gymName: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) throw new Error('Member phone must include a valid country code for WhatsApp.');
  const text = `Hello ${memberName}, this is a friendly reminder from ${gymName}. Your membership is due to end on ${endsOn}. Please contact us if you would like to renew. Thank you!`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
