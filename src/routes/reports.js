const express = require('express');
const fetch   = require('node-fetch');
const pool    = require('../db/pool');
const router  = express.Router();

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash-latest:generateContent';

async function callGemini(prompt) {
    const key = process.env.GEMINI_API_KEY;
    if (!key || key === 'your-gemini-api-key-here') throw new Error('GEMINI_API_KEY not set in .env');
    const res  = await fetch(`${GEMINI_URL}?key=${key}`, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Gemini API error');
    return data.candidates?.[0]?.content?.parts?.[0]?.text || 'No response.';
}

router.get('/summary', async (req, res, next) => {
    try {
        const [stats, byCategory, byChannel] = await Promise.all([
            pool.query(`SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status='pending') AS pending, COUNT(*) FILTER (WHERE status='in-progress') AS in_progress, COUNT(*) FILTER (WHERE status='resolved') AS resolved, COUNT(*) FILTER (WHERE status='escalated') AS escalated, COUNT(*) FILTER (WHERE priority='high') AS high_priority, COUNT(*) FILTER (WHERE sla_percent<30) AS sla_breached FROM complaints`),
            pool.query(`SELECT category, COUNT(*) AS count FROM complaints GROUP BY category ORDER BY count DESC`),
            pool.query(`SELECT channel, COUNT(*) AS total, COUNT(*) FILTER (WHERE status='resolved') AS resolved FROM complaints GROUP BY channel ORDER BY total DESC`),
        ]);
        res.json({ kpis: stats.rows[0], by_category: byCategory.rows, by_channel: byChannel.rows });
    } catch (err) { next(err); }
});

router.get('/escalations', async (req, res, next) => {
    try {
        const r = await pool.query(`SELECT c.*, u.name AS assigned_name FROM complaints c LEFT JOIN users u ON u.id=c.assigned_to WHERE c.priority='high' OR c.status='escalated' ORDER BY c.sla_percent ASC, c.created_at DESC`);
        res.json(r.rows);
    } catch (err) { next(err); }
});

router.post('/ai-narrative', async (req, res, next) => {
    try {
        const s = await pool.query(`SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status='resolved') AS resolved, COUNT(*) FILTER (WHERE priority='high') AS high_priority, COUNT(*) FILTER (WHERE status='escalated') AS escalated FROM complaints`);
        const cats = await pool.query(`SELECT category, COUNT(*) AS count FROM complaints GROUP BY category ORDER BY count DESC LIMIT 3`);
        const catList = cats.rows.map(r => `${r.category} (${r.count})`).join(', ');
        const d = s.rows[0];
        const text = await callGemini(`Write a formal regulatory complaint handling report for RBI submission.
Stats: Total: ${d.total}, Resolved: ${d.resolved}, High Priority: ${d.high_priority}, Escalated: ${d.escalated}
Top categories: ${catList}
Write exactly 3 formal paragraphs: (1) summary, (2) resolution performance, (3) compliance commitments. Under 200 words. Formal tone.`);
        res.json({ narrative: text });
    } catch (err) { next(err); }
});

module.exports = router;
