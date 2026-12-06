const supabase = require('../config/supabase');
const logger = require('../utils/logger');
const { unwrap } = require('../utils/db');
const realtime = require('./realtime.service');

/**
 * In-app notifications: stored so they survive a closed app, and pushed live to any open one.
 */

function toNotification(row) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    data: row.data,
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

/** Saves and pushes a notification. Never throws - a failed notification must not fail the action. */
async function notify(userId, { type, title, body, data = {} }) {
  const { data: row, error } = await supabase
    .from('notifications')
    .insert({ user_id: userId, type, title, body, data })
    .select('*')
    .single();
  if (error) {
    logger.error('Notification write failed', { type, error: error.message });
    return;
  }
  realtime.toUser(userId, 'notification', toNotification(row));
}

/** Notifies every staff member of a hospital. */
async function notifyHospitalStaff(hospitalId, notification) {
  const { data, error } = await supabase.from('hospital_staff').select('user_id').eq('hospital_id', hospitalId);
  if (error) {
    logger.error('Could not load hospital staff', { error: error.message });
    return;
  }
  await Promise.all(data.map((s) => notify(s.user_id, notification)));
}

async function list(userId, { limit = 30 } = {}) {
  const [rows, unread] = await Promise.all([
    supabase.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(limit),
    supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', userId).is('read_at', null),
  ]);
  if (unread.error) unwrap(unread);
  return { notifications: unwrap(rows).map(toNotification), unreadCount: unread.count ?? 0 };
}

/** Marks the given notifications (or all when ids is empty) as read. */
async function markRead(userId, ids = []) {
  let query = supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', userId).is('read_at', null);
  if (ids.length) query = query.in('id', ids);
  unwrap(await query);
  return list(userId);
}

module.exports = { notify, notifyHospitalStaff, list, markRead };
