require('dotenv').config();
const { Pool } = require('pg');
const bcrypt   = require('bcryptjs');

const pool = new Pool({
    host    : process.env.DB_HOST     || 'localhost',
    port    : parseInt(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME     || 'ucccd_db',
    user    : process.env.DB_USER     || 'postgres',
    password: process.env.DB_PASSWORD || '',
    ssl     : { rejectUnauthorized: false },
});
async function init() {
    const client = await pool.connect();
    try {
        console.log('\n🚀 Initialising UCCCD database...\n');

        await client.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);

        await client.query(`
            CREATE TABLE IF NOT EXISTS users (
                id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                name       VARCHAR(100) NOT NULL,
                email      VARCHAR(150) UNIQUE NOT NULL,
                password   VARCHAR(255) NOT NULL,
                role       VARCHAR(20) NOT NULL DEFAULT 'agent'
                             CHECK (role IN ('admin','agent','manager')),
                is_active  BOOLEAN NOT NULL DEFAULT true,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                last_login TIMESTAMPTZ
            );
        `);
        console.log('✅  Table: users');

        await client.query(`
            CREATE TABLE IF NOT EXISTS complaints (
                id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                complaint_ref  VARCHAR(30) UNIQUE NOT NULL,
                customer_name  VARCHAR(100) NOT NULL,
                customer_id    VARCHAR(30),
                customer_phone VARCHAR(20),
                customer_email VARCHAR(150),
                channel        VARCHAR(30) NOT NULL,
                category       VARCHAR(20) NOT NULL,
                priority       VARCHAR(10) NOT NULL DEFAULT 'medium',
                status         VARCHAR(20) NOT NULL DEFAULT 'pending',
                sentiment      VARCHAR(10) NOT NULL DEFAULT 'neutral',
                issue_title    VARCHAR(200) NOT NULL,
                description    TEXT NOT NULL,
                ai_response    TEXT,
                sla_percent    SMALLINT NOT NULL DEFAULT 80,
                assigned_to    UUID REFERENCES users(id) ON DELETE SET NULL,
                created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
                created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                resolved_at    TIMESTAMPTZ
            );
        `);
        console.log('✅  Table: complaints');

        await client.query(`
            CREATE TABLE IF NOT EXISTS activity_log (
                id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
                user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
                action       VARCHAR(50) NOT NULL,
                note         TEXT,
                created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
        `);
        console.log('✅  Table: activity_log');

        await client.query(`
            CREATE INDEX IF NOT EXISTS idx_complaints_status   ON complaints(status);
            CREATE INDEX IF NOT EXISTS idx_complaints_priority ON complaints(priority);
            CREATE INDEX IF NOT EXISTS idx_complaints_category ON complaints(category);
            CREATE INDEX IF NOT EXISTS idx_complaints_created  ON complaints(created_at DESC);
        `);
        console.log('✅  Indexes created');

        await client.query(`
            CREATE OR REPLACE FUNCTION update_updated_at()
            RETURNS TRIGGER AS $$
            BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
            $$ LANGUAGE plpgsql;
            DROP TRIGGER IF EXISTS trg_complaints_updated ON complaints;
            CREATE TRIGGER trg_complaints_updated
                BEFORE UPDATE ON complaints
                FOR EACH ROW EXECUTE FUNCTION update_updated_at();
        `);
        console.log('✅  Trigger: auto updated_at');

        const hash      = await bcrypt.hash('Admin@123', 10);
        const agentHash = await bcrypt.hash('Agent@123', 10);
        await client.query(`
            INSERT INTO users (name, email, password, role) VALUES
                ('Admin User',    'admin@ucccd.in',   $1, 'admin'),
                ('Priya Manager', 'manager@ucccd.in', $1, 'manager'),
                ('Rahul Agent',   'agent@ucccd.in',   $2, 'agent')
            ON CONFLICT (email) DO NOTHING;
        `, [hash, agentHash]);
        console.log('✅  Seeded: 3 users (admin / manager / agent)');

        await client.query(`
            INSERT INTO complaints (complaint_ref,customer_name,customer_id,customer_phone,customer_email,channel,category,priority,status,sentiment,issue_title,description,ai_response,sla_percent) VALUES
            ('CMP-2025-1001','Rahul Sharma','CUST-0891','+91 98765 43210','r.sharma@email.com','Call Center','atm','high','pending','negative','ATM Withdrawal Failed','Customer attempted withdrawal of Rs.10000 but amount was debited without dispensing cash.','Dear Mr. Sharma, We sincerely apologise. Our team has initiated an immediate reversal expected within 24 hours.',25),
            ('CMP-2025-1002','Priya Patel','CUST-0892','+91 87654 32109','p.patel@email.com','Web Form','card','medium','in-progress','neutral','Debit Card Blocked','Card blocked after 3 wrong PIN attempts during online checkout.','Dear Ms. Patel, Please visit your nearest branch with valid ID to unblock your card.',55),
            ('CMP-2025-1003','Amit Kumar','CUST-0893','+91 76543 21098','a.kumar@email.com','Email','digital','low','resolved','neutral','Net Banking Login Issue','Unable to login due to forgotten password. OTP not being received.','Dear Mr. Kumar, Your net banking credentials have been reset. Please check your email.',90),
            ('CMP-2025-1004','Sneha Reddy','CUST-0894','+91 65432 10987','s.reddy@email.com','Social Media','account','high','escalated','negative','Unauthorised Debit Rs.5000','Unrecognised debit of Rs.5000 from savings account. Customer suspects fraud.','Dear Ms. Reddy, Your case has been escalated to our Fraud Investigation Team.',15),
            ('CMP-2025-1005','Vikram Singh','CUST-0895','+91 54321 09876','v.singh@email.com','Call Center','loan','medium','pending','negative','Loan EMI Deducted Twice','EMI of Rs.18500 was deducted twice on the same day.','Dear Mr. Singh, A reversal has been initiated and will reflect within 2 working days.',45),
            ('CMP-2025-1006','Anjali Nair','CUST-0896','+91 43210 98765','a.nair@email.com','Web Form','digital','high','in-progress','negative','Mobile App Crash on Transfer','Mobile banking app crashes on IMPS transfers above Rs.25000 on iOS 16+.','Dear Ms. Nair, A hotfix is releasing within 48 hours. Please use net banking for now.',30),
            ('CMP-2025-1007','Rohan Gupta','CUST-0897','+91 32109 87654','r.gupta@email.com','Email','account','low','pending','neutral','FD Premature Closure Dispute','Customer was charged 1.5% penalty for FD closure without prior intimation.','Dear Mr. Gupta, A senior officer will review your case and contact you within 24 hours.',70)
            ON CONFLICT (complaint_ref) DO NOTHING;
        `);
        console.log('✅  Seeded: 7 demo complaints');

        console.log('\n🎉  Database initialised successfully!\n');
        console.log('  Login credentials:');
        console.log('  ┌──────────────────────┬────────────┬─────────┐');
        console.log('  │ Email                │ Password   │ Role    │');
        console.log('  ├──────────────────────┼────────────┼─────────┤');
        console.log('  │ admin@ucccd.in       │ Admin@123  │ admin   │');
        console.log('  │ manager@ucccd.in     │ Admin@123  │ manager │');
        console.log('  │ agent@ucccd.in       │ Agent@123  │ agent   │');
        console.log('  └──────────────────────┴────────────┴─────────┘\n');

    } catch (err) {
        console.error('❌  Init failed:', err.message);
        process.exit(1);
    } finally {
        client.release();
        await pool.end();
    }
}

init();
