import { digestSlot } from '../../apps/api/src/modules/jobs/calendar';

describe('Local digest windows', () => {
  it('uses the local weekday across the international date boundary', () => {
    const now = new Date('2026-12-06T20:00:00Z');
    expect(digestSlot(now, 'Pacific/Auckland')).toEqual({
      day: '2026-12-07',
      eligible: true,
      monday: true,
    });
    expect(digestSlot(now, 'America/Los_Angeles').monday).toBe(false);
  });

  it('opens at local 09:00 on both sides of a daylight-saving change', () => {
    expect(digestSlot(new Date('2026-03-07T13:59:00Z'), 'America/New_York').eligible).toBe(false);
    expect(digestSlot(new Date('2026-03-07T14:00:00Z'), 'America/New_York').eligible).toBe(true);
    expect(digestSlot(new Date('2026-03-08T12:59:00Z'), 'America/New_York').eligible).toBe(false);
    expect(digestSlot(new Date('2026-03-08T13:00:00Z'), 'America/New_York').eligible).toBe(true);
  });
});
