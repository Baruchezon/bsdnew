'use strict';
const validInstant = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v));
const ACTIVE_GAP = 90;
function activeSeconds(prior, next) {
  const delta = (Date.parse(next) - Date.parse(prior)) / 1000;
  return Number.isFinite(delta) && delta > 0 && delta <= ACTIVE_GAP ? Math.min(60, Math.floor(delta)) : 0;
}
function allowedAdmin(user) { return !!user && user.role === 'admin' && !user.sync && Number(user.id) > 0; }
function redactActivity(row) {
  return {who:row.who,what:row.what,item_id:row.item_id,at:row.at};
}
function documentMeta(item) {
  const d = item.data || {};
  const upload = validInstant(d.uploaded_at) ? d.uploaded_at : validInstant(d.drive_created_at) ? d.drive_created_at : null;
  return {
    author: d.author || null, signed_by: d.signed_by || null,
    uploader: d.uploaded_by_verified === true && typeof d.uploaded_by === 'string' ? d.uploaded_by : null,
    uploaded_at: upload, ingested_at: item.created_at || null,
    upload_date_source: upload ? (d.uploaded_at ? 'source_upload' : 'drive_created') : null
  };
}
module.exports = {activeSeconds, allowedAdmin, documentMeta, redactActivity, validInstant};
