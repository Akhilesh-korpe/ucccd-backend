const express = require('express');
const fetch   = require('node-fetch');
const pool    = require('../db/pool');
const router  = express.Router();

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash-latest:generateContent';

async function callGemini(prompt) {
    const key = process.env.GEMINI_API_KEY;
    if (!key || key === 'your-gemini-api-key-here') {
        throw new Error('GEMINI_API_KEY not set in .env file. Get free key at https://aistudio.google.com/app/apikey');
    }
    const res  = await fetch(`${GEMINI_URL}?key=${key}`, {
        method : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body   : JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Gemini API error');
    return data.candidates?.[0]?.content?.parts?.[0]?.text || 'No response generated.';
}

// POST /api/ai/draft-response
router.post('/draft-response', async (req, res, next) => {
    try {
        let { complaint_id, customer_name, issue_title, description, priority, sentiment } = req.body;
        if (complaint_id) {
            const r = await pool.query('SELECT * FROM complaints WHERE id=$1', [complaint_id]);
            if (!r.rows[0]) return res.status(404).json({ error: 'Complaint not found.' });
            const c = r.rows[0];
            customer_name = c.customer_name; issue_title = c.issue_title;
            description   = c.description;   priority    = c.priority; sentiment = c.sentiment;
        }
        if (!customer_name || !description) return res.status(400).json({ error: 'Required: customer_name, description' });

        const firstName = customer_name.split(' ')[0];
        const text = await callGemini(`You are a senior bank customer service agent. Write a professional, empathetic draft response to this complaint.
Customer: ${customer_name}
Issue: ${issue_title}
Description: ${description}
Priority: ${priority || 'medium'}
Sentiment: ${sentiment || 'neutral'}

Rules:
- Start with "Dear ${firstName},"
- Write exactly 2-3 short paragraphs
- Be specific and empathetic
- End with a clear next step
- No subject line, no signature`);

        if (complaint_id) {
            await pool.query('UPDATE complaints SET ai_response=$1 WHERE id=$2', [text, complaint_id]);
            await pool.query(`INSERT INTO activity_log (complaint_id,user_id,action,note) VALUES ($1,$2,'ai_drafted','AI response generated')`, [complaint_id, req.user.id]);
        }
        res.json({ ai_response: text });
    } catch (err) { next(err); }
});

// POST /api/ai/trend-analysis
router.post('/trend-analysis', async (req, res, next) => {
    try {
        const r = await pool.query(`SELECT priority,issue_title,category,sentiment,status FROM complaints ORDER BY created_at DESC LIMIT 50`);
        if (!r.rows.length) return res.json({ analysis: 'No complaint data available yet.' });

        const summary = r.rows.map(c => `[${c.priority.toUpperCase()}] ${c.issue_title} | ${c.category} | Sentiment: ${c.sentiment} | Status: ${c.status}`).join('\n');
        const text = await callGemini(`You are a bank complaint analytics expert. Analyse this complaint data and provide:

1. **Top 2 Emerging Trends** - what issue types are spiking?
2. **Root Cause** - what systemic problem is causing multiple complaints?
3. **Immediate Actions** - 3 bullet points, specific and actionable

Keep total response under 200 words. Be direct and specific.

Complaint data:
${summary}`);

        res.json({ analysis: text });
    } catch (err) { next(err); }
});

// POST /api/ai/categorise
router.post('/categorise', async (req, res, next) => {
    try {
        const { description, issue_title } = req.body;
        if (!description) return res.status(400).json({ error: 'Required: description' });

        const text = await callGemini(`Classify this bank complaint. Respond ONLY with valid JSON, no markdown:
{"category":"atm|card|account|digital|loan|other","priority":"high|medium|low","sentiment":"positive|neutral|negative","tags":["tag1","tag2"]}

Issue: ${issue_title || ''}
Description: ${description}`);

        let result;
        try {
            const clean = text.replace(/```json|```/g, '').trim();
            result = JSON.parse(clean);
        } catch {
            result = { category: 'other', priority: 'medium', sentiment: 'neutral', tags: [] };
        }
        res.json(result);
    } catch (err) { next(err); }
});

module.exports = router;
