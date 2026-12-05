import { describe, expect, it } from 'vitest';
import { makeWhatsAppLink, membershipStatus, snapshotTotal } from '../src/subscriptions.js';

describe('subscription rules', () => {
  it('keeps plan and package prices as a precise snapshot total', () => {
    expect(snapshotTotal({
      planName: '3 months', packageName: 'Gym + MMA', services: ['Gym', 'MMA'], durationMonths: 3,
      planPricePaise: 150000, packagePricePaise: 40000
    })).toBe(190000);
  });

  it('marks a membership ending within five days orange', () => {
    expect(membershipStatus('2026-12-08', 'active', new Date('2026-12-03T12:00:00Z'))).toBe('expiring_soon');
  });

  it('marks an earlier date red and respects termination', () => {
    expect(membershipStatus('2026-12-02', 'active', new Date('2026-12-03T12:00:00Z'))).toBe('expired');
    expect(membershipStatus('2026-12-31', 'terminated', new Date('2026-12-03T12:00:00Z'))).toBe('terminated');
  });

  it('creates a safe manual WhatsApp click-to-chat URL', () => {
    const link = makeWhatsAppLink('+91 98765 43210', 'Asha', '2026-12-10', 'Peak Gym');
    expect(link).toContain('https://wa.me/919876543210?text=');
    expect(decodeURIComponent(link)).toContain('Hello Asha');
  });
});
