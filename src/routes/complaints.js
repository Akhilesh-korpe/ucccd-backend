const express = require('express');
const pool    = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const router  = express.Router();

async function generateRef() {
    const year   = new Date().getFullYear();
    const result = await pool.query("SELECT COUNT(*) FROM complaints WHERE complaint_ref LIKE $1", [`CMP-${year}-%`]);
    return `CMP-${year}-${parseInt(result.rows[0].count) + 1001}`;
}

router.get('/stats', async (req, res, next) => {
    try {
        const r = await pool.query(`
            SELECT
                COUNT(*) AS total,
                COUNT(*) FILTER (WHERE status='pending')     AS pending,
                COUNT(*) FILTER (WHERE status='in-progress') AS in_progress,
                COUNT(*) FILTER (WHERE status='resolved')    AS resolved,
                COUNT(*) FILTER (WHERE status='escalated')   AS escalated,
                COUNT(*) FILTER (WHERE priority='high')      AS high_priority,
                COUNT(*) FILTER (WHERE sla_percent < 30)     AS sla_breached
            FROM complaints`);
        res.json(r.rows[0]);
    } catch (err) { next(err); }
});

router.get('/', async (req, res, next) => {
    try {
        const { page=1, limit=50, category, status, priority, search } = req.query;
        const offset = (parseInt(page)-1) * parseInt(limit);
        const conds = [], vals = [];
        let i = 1;
        if (category) { conds.push(`category=$${i++}`); vals.push(category); }
        if (status)   { conds.push(`status=$${i++}`);   vals.push(status); }
        if (priority) { conds.push(`priority=$${i++}`); vals.push(priority); }
        if (search)   { conds.push(`(customer_name ILIKE $${i} OR complaint_ref ILIKE $${i} OR issue_title ILIKE $${i})`); vals.push(`%${search}%`); i++; }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        const count = await pool.query(`SELECT COUNT(*) FROM complaints ${where}`, vals);
        const data  = await pool.query(`SELECT c.*, u.name AS assigned_name FROM complaints c LEFT JOIN users u ON u.id=c.assigned_to ${where} ORDER BY c.created_at DESC LIMIT $${i} OFFSET $${i+1}`, [...vals, parseInt(limit), offset]);
        res.json({ data: data.rows, pagination: { page: parseInt(page), limit: parseInt(limit), total: parseInt(count.rows[0].count) } });
    } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
    try {
        const r = await pool.query(`SELECT c.*, u.name AS assigned_name FROM complaints c LEFT JOIN users u ON u.id=c.assigned_to WHERE c.id=$1`, [req.params.id]);
        if (!r.rows[0]) return res.status(404).json({ error: 'Complaint not found.' });
        const logs = await pool.query(`SELECT al.*, u.name AS user_name FROM activity_log al LEFT JOIN users u ON u.id=al.user_id WHERE al.complaint_id=$1 ORDER BY al.created_at DESC`, [req.params.id]);
        res.json({ ...r.rows[0], activity: logs.rows });
    } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
    try {
        const { customer_name, customer_id, customer_phone, customer_email, channel, category, priority, issue_title, description, ai_response } = req.body;
        if (!customer_name || !channel || !category || !issue_title || !description)
            return res.status(400).json({ error: 'Required: customer_name, channel, category, issue_title, description' });
        const ref = await generateRef();
        const r   = await pool.query(
            `INSERT INTO complaints (complaint_ref,customer_name,customer_id,customer_phone,customer_email,channel,category,priority,issue_title,description,ai_response,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
            [ref, customer_name, customer_id||null, customer_phone||null, customer_email||null, channel, category, priority||'medium', issue_title, description, ai_response||null, req.user.id]
        );
        await pool.query(`INSERT INTO activity_log (complaint_id,user_id,action,note) VALUES ($1,$2,'created','Complaint logged')`, [r.rows[0].id, req.user.id]);
        res.status(201).json(r.rows[0]);
    } catch (err) { next(err); }
});

router.patch('/:id', async (req, res, next) => {
    try {
        const allowed = ['status','priority','assigned_to','ai_response','sla_percent','sentiment'];
        const updates = [], vals = [];
        let i = 1;
        for (const key of allowed) {
            if (req.body[key] !== undefined) { updates.push(`${key}=$${i++}`); vals.push(req.body[key]); }
        }
        if (!updates.length) return res.status(400).json({ error: 'No valid fields to update.' });
        if (req.body.status === 'resolved') updates.push(`resolved_at=NOW()`);
        vals.push(req.params.id);
        const r = await pool.query(`UPDATE complaints SET ${updates.join(',')} WHERE id=$${i} RETURNING *`, vals);
        if (!r.rows[0]) return res.status(404).json({ error: 'Complaint not found.' });
        await pool.query(`INSERT INTO activity_log (complaint_id,user_id,action,note) VALUES ($1,$2,'updated',$3)`, [req.params.id, req.user.id, `Updated: ${Object.keys(req.body).join(', ')}`]);
        res.json(r.rows[0]);
    } catch (err) { next(err); }
});

router.delete('/:id', requireRole('admin'), async (req, res, next) => {
    try {
        const r = await pool.query('DELETE FROM complaints WHERE id=$1 RETURNING id,complaint_ref', [req.params.id]);
        if (!r.rows[0]) return res.status(404).json({ error: 'Not found.' });
        res.json({ message: `Deleted ${r.rows[0].complaint_ref}` });
    } catch (err) { next(err); }
});

module.exports = router;
