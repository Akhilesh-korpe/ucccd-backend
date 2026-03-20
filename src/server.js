require('dotenv').config();
const express   = require('express');
const cors      = require('cors');
const rateLimit = require('express-rate-limit');

const authRoutes      = require('./routes/auth');
const complaintRoutes = require('./routes/complaints');
const aiRoutes        = require('./routes/ai');
const reportRoutes    = require('./routes/reports');
const { errorHandler }  = require('./middleware/errorHandler');
const { authenticate }  = require('./middleware/auth');

const app  = express();
const PORT = process.env.PORT || 5000;

app.use(cors({ origin: '*', methods: ['GET','POST','PUT','PATCH','DELETE'], allowedHeaders: ['Content-Type','Authorization'] }));
app.use(express.json({ limit: '10mb' }));

const limiter = rateLimit({ windowMs: 15*60*1000, max: 200, message: { error: 'Too many requests.' } });
app.use('/api/', limiter);
const path = require('path');
app.use(express.static(path.join(__dirname, '../../')));

app.get('/health', (req, res) => res.json({ status:'ok', service:'UCCCD API', version:'2.0.0', time: new Date().toISOString() }));

app.use('/api/auth',       authRoutes);
app.use('/api/complaints', authenticate, complaintRoutes);
app.use('/api/ai',         authenticate, aiRoutes);
app.use('/api/reports',    authenticate, reportRoutes);

app.use((req, res) => res.status(404).json({ error: `Route ${req.method} ${req.path} not found` }));
app.use(errorHandler);

app.listen(PORT, () => {
    console.log(`\n✅  UCCCD API running on http://localhost:${PORT}`);
    console.log(`📋  Health:      http://localhost:${PORT}/health`);
    console.log(`🔐  Auth:        POST /api/auth/login`);
    console.log(`📂  Complaints:  /api/complaints`);
    console.log(`🤖  AI:          /api/ai`);
    console.log(`📊  Reports:     /api/reports\n`);
});

module.exports = app;
