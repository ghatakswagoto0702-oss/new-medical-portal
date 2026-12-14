const path = require('path');
const express = require('express');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const PORT = process.env.PORT || 8000;
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DB_PATH = path.join(__dirname, 'portal.db');

app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-User-Role,X-User-Email');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.static(PROJECT_ROOT));

const db = new sqlite3.Database(DB_PATH);

function runAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
}

function getAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function allAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

const DEFAULT_SLOTS = [
  { slot_time: '9:00 AM', doctor_name: 'Dr. Ananya Sharma', specialty: 'Cardiologist', chamber: 'Dhaka - Shyamoli', exp: '12+ years exp.', rating: '4.9 (320)' },
  { slot_time: '10:30 AM', doctor_name: 'Dr. Meera Reddy', specialty: 'Orthopedic Surgeon', chamber: 'Dhanmondi', exp: '15+ years exp.', rating: '4.8 (276)' },
  { slot_time: '2:30 PM', doctor_name: 'Dr. Vikram Singh', specialty: 'Dermatologist', chamber: 'Uttara', exp: '10+ years exp.', rating: '4.9 (185)' },
  { slot_time: '4:00 PM', doctor_name: 'Dr. Rafiqul Islam', specialty: 'Neurologist', chamber: 'Banani', exp: '14+ years exp.', rating: '4.9 (214)' },
  { slot_time: '5:30 PM', doctor_name: 'Dr. Nadia Rahman', specialty: 'Ophthalmologist', chamber: 'Mirpur', exp: '9+ years exp.', rating: '4.8 (162)' }
];

const DEFAULT_ROOMS = [
  { id: 'general', name: 'General Ward', available: 56, total: 80 },
  { id: 'private', name: 'Private Room', available: 45, total: 60 },
  { id: 'emergency', name: 'Emergency Room', available: 12, total: 20 },
  { id: 'icu', name: 'ICU', available: 10, total: 16 },
  { id: 'ot', name: 'Operation Theatre', available: 4, total: 6 }
];

const DEFAULT_INVENTORY = [
  { id: 'cbc-kit', name: 'CBC Blood Test Reagent Kit', category: 'Lab', stock: 42 },
  { id: 'paracetamol-iv', name: 'IV Paracetamol 500mg Vial', category: 'Pharmacy', stock: 12 },
  { id: 'insulin-pen', name: 'Insulin Glargine Cartridge', category: 'Pharmacy', stock: 28 },
  { id: 'ecg-roll', name: 'Thermal ECG Paper Roll', category: 'Lab', stock: 9 }
];

async function initDatabase() {
  await runAsync(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'doctor', 'patient')),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await runAsync(`
    CREATE TABLE IF NOT EXISTS doctors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      specialty TEXT NOT NULL,
      chamber TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      added_by_admin INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await runAsync(`
    CREATE TABLE IF NOT EXISTS slot_roster (
      slot_time TEXT PRIMARY KEY,
      doctor_name TEXT NOT NULL,
      specialty TEXT NOT NULL,
      chamber TEXT NOT NULL,
      exp TEXT DEFAULT '10+ years exp.',
      rating TEXT DEFAULT '4.9 (210)'
    )
  `);

  await runAsync(`
    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_name TEXT NOT NULL DEFAULT 'Swagoto',
      doctor_name TEXT NOT NULL,
      slot_time TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT 'Dhaka - Shyamoli',
      status TEXT NOT NULL DEFAULT 'Confirmed',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await runAsync(`
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      available INTEGER NOT NULL,
      total INTEGER NOT NULL
    )
  `);

  await runAsync(`
    CREATE TABLE IF NOT EXISTS inventory (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      stock INTEGER NOT NULL
    )
  `);

  for (const s of DEFAULT_SLOTS) {
    await runAsync(
      `INSERT OR IGNORE INTO slot_roster (slot_time, doctor_name, specialty, chamber, exp, rating) VALUES (?, ?, ?, ?, ?, ?)`,
      [s.slot_time, s.doctor_name, s.specialty, s.chamber, s.exp, s.rating]
    );
  }

  for (const r of DEFAULT_ROOMS) {
    await runAsync(
      `INSERT OR IGNORE INTO rooms (id, name, available, total) VALUES (?, ?, ?, ?)`,
      [r.id, r.name, r.available, r.total]
    );
  }

  for (const item of DEFAULT_INVENTORY) {
    await runAsync(
      `INSERT OR IGNORE INTO inventory (id, name, category, stock) VALUES (?, ?, ?, ?)`,
      [item.id, item.name, item.category, item.stock]
    );
  }

  const apptCount = await getAsync(`SELECT COUNT(*) AS cnt FROM appointments`);
  if (!apptCount || apptCount.cnt === 0) {
    await runAsync(
      `INSERT INTO appointments (patient_name, doctor_name, slot_time, location, status) VALUES (?, ?, ?, ?, ?)`,
      ['Swagoto', 'Dr. Ananya Sharma', '9:00 AM', 'Dhaka - Shyamoli', 'Confirmed']
    );
  }
}

function normalizeRole(role) {
  const r = String(role || '').trim().toLowerCase();
  if (r === 'admin') return 'admin';
  if (r === 'doctor') return 'doctor';
  return 'patient';
}

async function resolveVerifiedRole(req) {
  const email = String(req.headers['x-user-email'] || req.body?.email || '').trim().toLowerCase();
  if (email) {
    const dbUser = await getAsync(`SELECT role FROM users WHERE email = ?`, [email]);
    if (dbUser && dbUser.role) {
      return normalizeRole(dbUser.role);
    }
  }
  return normalizeRole(req.headers['x-user-role'] || req.body?.role || 'patient');
}

function requireRole(allowedRoles) {
  return async (req, res, next) => {
    try {
      const verifiedRole = await resolveVerifiedRole(req);
      if (!allowedRoles.includes(verifiedRole)) {
        return res.status(403).json({
          ok: false,
          error: `Access denied: role '${verifiedRole}' is not permitted for this action.`
        });
      }
      req.userRole = verifiedRole;
      next();
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  };
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'CarePoint Backend API', db: 'SQLite' });
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const requestedRole = normalizeRole(req.body?.role);

    if (!email || !email.includes('@') || !password.trim()) {
      return res.status(400).json({ ok: false, error: 'Valid email and password are required.' });
    }

    let user = await getAsync(`SELECT id, name, email, password, role FROM users WHERE email = ?`, [email]);
    if (!user) {
      const derivedName = String(req.body?.name || '').trim() || email.split('@')[0];
      const role = requestedRole || (email.includes('admin') ? 'admin' : email.startsWith('dr.') ? 'doctor' : 'patient');
      await runAsync(`INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)`, [derivedName, email, password, role]);
      user = await getAsync(`SELECT id, name, email, role FROM users WHERE email = ?`, [email]);
    } else if (user.password !== password) {
      return res.status(401).json({ ok: false, error: 'Invalid password for this account.' });
    } else {
      user = { id: user.id, name: user.name, email: user.email, role: user.role };
    }

    res.json({ ok: true, user });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/auth/signup', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const role = normalizeRole(req.body?.role);

    if (!name || !email || !email.includes('@') || password.length < 4) {
      return res.status(400).json({ ok: false, error: 'Name, valid email, and password (4+ chars) are required.' });
    }

    await runAsync(
      `INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET name = excluded.name, password = excluded.password, role = excluded.role`,
      [name, email, password, role]
    );
    const user = await getAsync(`SELECT id, name, email, role FROM users WHERE email = ?`, [email]);
    res.status(201).json({ ok: true, user });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/users/me', async (req, res) => {
  try {
    const email = String(req.query?.email || req.headers['x-user-email'] || '').trim().toLowerCase();
    if (!email) return res.json({ ok: true, user: null });
    const user = await getAsync(`SELECT id, name, email, role FROM users WHERE email = ?`, [email]);
    res.json({ ok: true, user: user || null });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Doctors endpoints
app.get('/api/doctors', async (req, res) => {
  try {
    const rows = await allAsync(`SELECT * FROM doctors WHERE added_by_admin = 1 ORDER BY id DESC`);
    res.json({ ok: true, doctors: rows.map((r) => ({ ...r, active: Boolean(r.active), addedByAdmin: Boolean(r.added_by_admin) })) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/doctors', requireRole(['admin']), async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const specialty = String(req.body?.specialty || '').trim();
    const chamber = String(req.body?.chamber || 'Dhaka - Shyamoli').trim();
    if (!name || !specialty) {
      return res.status(400).json({ ok: false, error: 'Doctor name and specialty are required.' });
    }
    const info = await runAsync(
      `INSERT INTO doctors (name, specialty, chamber, active, added_by_admin) VALUES (?, ?, ?, 1, 1)`,
      [name, specialty, chamber]
    );
    const created = await getAsync(`SELECT * FROM doctors WHERE id = ?`, [info.lastID]);
    res.status(201).json({ ok: true, doctor: { ...created, active: Boolean(created.active), addedByAdmin: true } });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.patch('/api/doctors/:id/toggle', requireRole(['admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const doc = await getAsync(`SELECT * FROM doctors WHERE id = ?`, [id]);
    if (!doc) return res.status(404).json({ ok: false, error: 'Doctor not found.' });
    const nextActive = doc.active ? 0 : 1;
    await runAsync(`UPDATE doctors SET active = ? WHERE id = ?`, [nextActive, id]);
    res.json({ ok: true, id, active: Boolean(nextActive) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.delete('/api/doctors/:id', requireRole(['admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    await runAsync(`DELETE FROM doctors WHERE id = ?`, [id]);
    res.json({ ok: true, id });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Slot roster endpoints
app.get('/api/slots', async (req, res) => {
  try {
    const rows = await allAsync(`SELECT * FROM slot_roster`);
    const roster = {};
    for (const r of rows) {
      roster[r.slot_time] = {
        doctor: r.doctor_name,
        specialty: r.specialty,
        chamber: r.chamber,
        exp: r.exp,
        rating: r.rating
      };
    }
    res.json({ ok: true, roster });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.put('/api/slots', requireRole(['admin']), async (req, res) => {
  try {
    const { slot_time, doctor, specialty, chamber } = req.body || {};
    if (!slot_time || !doctor) {
      return res.status(400).json({ ok: false, error: 'slot_time and doctor are required.' });
    }
    await runAsync(
      `INSERT INTO slot_roster (slot_time, doctor_name, specialty, chamber) VALUES (?, ?, ?, ?)
       ON CONFLICT(slot_time) DO UPDATE SET doctor_name = excluded.doctor_name, specialty = excluded.specialty, chamber = excluded.chamber`,
      [String(slot_time).trim(), String(doctor).trim(), String(specialty || 'Specialist').trim(), String(chamber || 'Dhaka - Shyamoli').trim()]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/slots/reset', requireRole(['admin']), async (req, res) => {
  try {
    for (const s of DEFAULT_SLOTS) {
      await runAsync(
        `UPDATE slot_roster SET doctor_name = ?, specialty = ?, chamber = ?, exp = ?, rating = ? WHERE slot_time = ?`,
        [s.doctor_name, s.specialty, s.chamber, s.exp, s.rating, s.slot_time]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Appointments endpoints
app.get('/api/appointments', async (req, res) => {
  try {
    const rows = await allAsync(`SELECT * FROM appointments ORDER BY id DESC`);
    res.json({ ok: true, appointments: rows });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/appointments', requireRole(['admin', 'doctor', 'patient']), async (req, res) => {
  try {
    const patient_name = String(req.body?.patient_name || 'Swagoto').trim();
    const doctor_name = String(req.body?.doctor_name || '').trim();
    const slot_time = String(req.body?.slot_time || '').trim();
    const location = String(req.body?.location || 'Dhaka - Shyamoli').trim();

    if (!doctor_name || !slot_time) {
      return res.status(400).json({ ok: false, error: 'doctor_name and slot_time are required.' });
    }

    const info = await runAsync(
      `INSERT INTO appointments (patient_name, doctor_name, slot_time, location, status) VALUES (?, ?, ?, ?, 'Confirmed')`,
      [patient_name, doctor_name, slot_time, location]
    );
    const created = await getAsync(`SELECT * FROM appointments WHERE id = ?`, [info.lastID]);
    res.status(201).json({ ok: true, appointment: created });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Rooms endpoints
app.get('/api/rooms', async (req, res) => {
  try {
    const rows = await allAsync(`SELECT * FROM rooms`);
    res.json({ ok: true, rooms: rows });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.patch('/api/rooms/:id', requireRole(['admin']), async (req, res) => {
  try {
    const id = String(req.params.id);
    const room = await getAsync(`SELECT * FROM rooms WHERE id = ?`, [id]);
    if (!room) return res.status(404).json({ ok: false, error: 'Room not found.' });
    const nextAvailable = Math.max(0, Math.min(room.total, Number(req.body?.available ?? room.available)));
    await runAsync(`UPDATE rooms SET available = ? WHERE id = ?`, [nextAvailable, id]);
    res.json({ ok: true, room: { ...room, available: nextAvailable } });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Inventory endpoints
app.get('/api/inventory', async (req, res) => {
  try {
    const rows = await allAsync(`SELECT * FROM inventory`);
    res.json({ ok: true, inventory: rows });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.patch('/api/inventory/:id', requireRole(['admin']), async (req, res) => {
  try {
    const id = String(req.params.id);
    const item = await getAsync(`SELECT * FROM inventory WHERE id = ?`, [id]);
    if (!item) return res.status(404).json({ ok: false, error: 'Inventory item not found.' });
    const nextStock = Math.max(0, Number(req.body?.stock ?? item.stock));
    await runAsync(`UPDATE inventory SET stock = ? WHERE id = ?`, [nextStock, id]);
    res.json({ ok: true, item: { ...item, stock: nextStock } });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

initDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Medical Portal Backend + Frontend running at http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize SQLite database:', err);
    process.exit(1);
  });
