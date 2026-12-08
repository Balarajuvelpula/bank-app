const express = require('express');
const { Pool } = require('pg');

const app = express();
app.use(express.json());

// PGHOST, PGUSER, PGPASSWORD, PGDATABASE come from environment variables
const pool = new Pool({ host: process.env.PGHOST || 'bank-db', port: 5432 });

const fail = (status, message) => Object.assign(new Error(message), { status });

app.get('/api/health', async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
});

app.get('/api/accounts', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT account_number, holder_name, balance FROM accounts ORDER BY id');
  res.json(rows);
});

app.get('/api/accounts/:acc/transactions', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT from_account, to_account, amount, type, created_at FROM transactions
     WHERE from_account = $1 OR to_account = $1
     ORDER BY created_at DESC LIMIT 20`, [req.params.acc]);
  res.json(rows);
});

app.post('/api/transfer', async (req, res) => {
  const { from, to } = req.body;
  const amount = String(req.body.amount ?? '');
  if (!from || !to || from === to || !/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
    return res.status(400).json({ error: 'Invalid transfer details' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Lock both accounts in a fixed order so two transfers can't deadlock
    const locked = await client.query(
      `SELECT account_number FROM accounts WHERE account_number = ANY($1)
       ORDER BY account_number FOR UPDATE`, [[from, to]]);
    if (locked.rowCount !== 2) throw fail(404, 'Account not found');

    const debit = await client.query(
      `UPDATE accounts SET balance = balance - $1
       WHERE account_number = $2 AND balance >= $1`, [amount, from]);
    if (debit.rowCount === 0) throw fail(400, 'Insufficient balance');

    await client.query(
      'UPDATE accounts SET balance = balance + $1 WHERE account_number = $2', [amount, to]);
    await client.query(
      `INSERT INTO transactions (from_account, to_account, amount, type)
       VALUES ($1, $2, $3, 'TRANSFER')`, [from, to, amount]);
    await client.query('COMMIT');
    res.json({ message: 'Transfer successful' });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(err.status || 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.use((err, req, res, next) => res.status(500).json({ error: err.message }));

app.listen(8080, '0.0.0.0', () => console.log('Bank backend listening on 8080'));
