const supabase = require('./config/supabase');
const env = require('./config/env');
const logger = require('./utils/logger');
const bookingService = require('./services/booking.service');
const emergencyService = require('./services/emergency.service');
const registry = require('./services/hospitalRegistry.service');

/**
 * Background work run by the API process:
 *  - every minute: release beds held by bookings whose hold expired
 *  - every 30 s:   pass emergencies the hospital has not accepted in time to the next hospital
 *  - (dev only, BED_SIMULATOR=true) every 20 s: admit or discharge a patient at a random
 *    demo hospital so live bed updates can be seen without real hospital staff
 */

function every(ms, name, task) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await task();
    } catch (err) {
      logger.error(`Job ${name} failed`, { error: err.message });
    } finally {
      running = false;
    }
  }, ms);
  timer.unref();
  return timer;
}

async function simulateBedChange() {
  const { data: rows, error } = await supabase
    .from('bed_inventory')
    .select('hospital_id, category, total, occupied, reserved, hospitals!inner(is_demo)')
    .eq('hospitals.is_demo', true);
  if (error || !rows?.length) return;

  const row = rows[Math.floor(Math.random() * rows.length)];
  const free = row.total - row.occupied - row.reserved;
  // Drift towards ~80% occupancy, like a busy hospital
  const belowTarget = row.occupied / Math.max(row.total, 1) < 0.8;
  const admit = free > 0 && Math.random() < (belowTarget ? 0.7 : 0.3);
  const occupied = admit ? row.occupied + 1 : Math.max(0, row.occupied - 1);
  if (occupied === row.occupied) return;

  const { error: rpcError } = await supabase.rpc('set_bed_inventory', {
    p_hospital: row.hospital_id,
    p_category: row.category,
    p_total: row.total,
    p_occupied: occupied,
    p_by: null,
  });
  if (!rpcError) await registry.publishBeds(row.hospital_id);
}

function start() {
  const timers = [
    every(60_000, 'expire-bookings', bookingService.expireStale),
    every(30_000, 'redirect-emergencies', emergencyService.redirectUnanswered),
  ];
  if (env.bedSimulator) {
    logger.info('Bed simulator on: demo hospitals will change bed counts every 20 seconds');
    timers.push(every(20_000, 'bed-simulator', simulateBedChange));
  }
  return () => timers.forEach(clearInterval);
}

module.exports = { start };
