import os
import sqlite3
from functools import wraps
from pathlib import Path
from flask import Flask, jsonify, request, send_from_directory

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
DB_PATH = BASE_DIR / "portal_py.db"

app = Flask(__name__, static_folder=str(PROJECT_ROOT), static_url_path="")

DEFAULT_SLOTS = [
    ("9:00 AM", "Dr. Ananya Sharma", "Cardiologist", "Dhaka - Shyamoli", "12+ years exp.", "4.9 (320)"),
    ("10:30 AM", "Dr. Meera Reddy", "Orthopedic Surgeon", "Dhanmondi", "15+ years exp.", "4.8 (276)"),
    ("2:30 PM", "Dr. Vikram Singh", "Dermatologist", "Uttara", "10+ years exp.", "4.9 (185)"),
    ("4:00 PM", "Dr. Rafiqul Islam", "Neurologist", "Banani", "14+ years exp.", "4.9 (214)"),
    ("5:30 PM", "Dr. Nadia Rahman", "Ophthalmologist", "Mirpur", "9+ years exp.", "4.8 (162)"),
]

DEFAULT_ROOMS = [
    ("general", "General Ward", 56, 80),
    ("private", "Private Room", 45, 60),
    ("emergency", "Emergency Room", 12, 20),
    ("icu", "ICU", 10, 16),
    ("ot", "Operation Theatre", 4, 6),
]

DEFAULT_INVENTORY = [
    ("cbc-kit", "CBC Blood Test Reagent Kit", "Lab", 42),
    ("paracetamol-iv", "IV Paracetamol 500mg Vial", "Pharmacy", 12),
    ("insulin-pen", "Insulin Glargine Cartridge", "Pharmacy", 28),
    ("ecg-roll", "Thermal ECG Paper Roll", "Lab", 9),
]


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with get_db() as conn:
        cur = conn.cursor()
        cur.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                password TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('admin', 'doctor', 'patient')),
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS doctors (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                specialty TEXT NOT NULL,
                chamber TEXT NOT NULL,
                active INTEGER NOT NULL DEFAULT 1,
                added_by_admin INTEGER NOT NULL DEFAULT 1,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS slot_roster (
                slot_time TEXT PRIMARY KEY,
                doctor_name TEXT NOT NULL,
                specialty TEXT NOT NULL,
                chamber TEXT NOT NULL,
                exp TEXT DEFAULT '10+ years exp.',
                rating TEXT DEFAULT '4.9 (210)'
            )
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS appointments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                patient_name TEXT NOT NULL DEFAULT 'Swagoto',
                doctor_name TEXT NOT NULL,
                slot_time TEXT NOT NULL,
                location TEXT NOT NULL DEFAULT 'Dhaka - Shyamoli',
                status TEXT NOT NULL DEFAULT 'Confirmed',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS rooms (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                available INTEGER NOT NULL,
                total INTEGER NOT NULL
            )
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS inventory (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                category TEXT NOT NULL,
                stock INTEGER NOT NULL
            )
        """)

        for s in DEFAULT_SLOTS:
            cur.execute(
                """
                INSERT OR IGNORE INTO slot_roster
                (slot_time, doctor_name, specialty, chamber, exp, rating)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                s,
            )

        for r in DEFAULT_ROOMS:
            cur.execute(
                "INSERT OR IGNORE INTO rooms (id, name, available, total) VALUES (?, ?, ?, ?)",
                r,
            )

        for item in DEFAULT_INVENTORY:
            cur.execute(
                "INSERT OR IGNORE INTO inventory (id, name, category, stock) VALUES (?, ?, ?, ?)",
                item,
            )

        cnt = cur.execute("SELECT COUNT(*) AS c FROM appointments").fetchone()["c"]
        if cnt == 0:
            cur.execute(
                """
                INSERT INTO appointments (patient_name, doctor_name, slot_time, location, status)
                VALUES (?, ?, ?, ?, ?)
                """,
                ("Swagoto", "Dr. Ananya Sharma", "9:00 AM", "Dhaka - Shyamoli", "Confirmed"),
            )

        conn.commit()


def normalize_role(role_val):
    r = str(role_val or "").strip().lower()
    if r in ("admin", "doctor", "patient"):
        return r
    return "patient"


def resolve_role(payload):
    email = str(request.headers.get("X-User-Email") or payload.get("email") or "").strip().lower()
    if email:
        with get_db() as conn:
            row = conn.execute("SELECT role FROM users WHERE email = ?", (email,)).fetchone()
            if row:
                return normalize_role(row["role"])
    header_role = request.headers.get("X-User-Role")
    if header_role:
        return normalize_role(header_role)
    return normalize_role(payload.get("role"))


def require_role(allowed_roles):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            payload = request.get_json(silent=True) or {}
            role = resolve_role(payload)
            if role not in allowed_roles:
                return jsonify({"ok": False, "error": f"Access denied for role: {role}"}), 403
            request.user_role = role
            return fn(*args, **kwargs)
        return wrapper
    return decorator


@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET,POST,PUT,PATCH,DELETE,OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type,Authorization,X-User-Role,X-User-Email"
    return response


@app.route("/", methods=["GET"])
def serve_index():
    return send_from_directory(PROJECT_ROOT, "index.html")


@app.route("/<path:filename>", methods=["GET"])
def serve_static(filename):
    target = PROJECT_ROOT / filename
    if target.exists() and target.is_file():
        return send_from_directory(PROJECT_ROOT, filename)
    return send_from_directory(PROJECT_ROOT, "index.html")


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"ok": True, "service": "CarePoint Flask Backend API", "db": "SQLite"})


@app.route("/api/auth/login", methods=["POST"])
def auth_login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email") or "").strip().lower()
    password = str(data.get("password") or "")
    requested_role = normalize_role(data.get("role"))

    if not email or "@" not in email or not password.strip():
        return jsonify({"ok": False, "error": "Valid email and password are required."}), 400

    with get_db() as conn:
        user = conn.execute("SELECT id, name, email, password, role FROM users WHERE email = ?", (email,)).fetchone()
        if not user:
            derived_name = str(data.get("name") or "").strip() or email.split("@")[0]
            role = requested_role or ("admin" if "admin" in email else "doctor" if email.startswith("dr.") else "patient")
            conn.execute(
                "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)",
                (derived_name, email, password, role),
            )
            conn.commit()
            user = conn.execute("SELECT id, name, email, password, role FROM users WHERE email = ?", (email,)).fetchone()
        elif user["password"] != password:
            return jsonify({"ok": False, "error": "Invalid password for this account."}), 401

        return jsonify({
            "ok": True,
            "user": {"id": user["id"], "name": user["name"], "email": user["email"], "role": user["role"]},
        })


@app.route("/api/auth/signup", methods=["POST"])
def auth_signup():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name") or "").strip()
    email = str(data.get("email") or "").strip().lower()
    password = str(data.get("password") or "")
    role = normalize_role(data.get("role"))

    if not name or not email or "@" not in email or len(password) < 4:
        return jsonify({"ok": False, "error": "Name, valid email, and password (4+ chars) are required."}), 400

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)
            ON CONFLICT(email) DO UPDATE SET name = excluded.name, password = excluded.password, role = excluded.role
            """,
            (name, email, password, role),
        )
        conn.commit()
        user = conn.execute("SELECT id, name, email, role FROM users WHERE email = ?", (email,)).fetchone()
        return jsonify({"ok": True, "user": dict(user)}), 201


@app.route("/api/doctors", methods=["GET"])
def list_doctors():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM doctors WHERE added_by_admin = 1 ORDER BY id DESC").fetchall()
        docs = [
            {
                "id": r["id"],
                "name": r["name"],
                "specialty": r["specialty"],
                "chamber": r["chamber"],
                "active": bool(r["active"]),
                "addedByAdmin": bool(r["added_by_admin"]),
            }
            for r in rows
        ]
        return jsonify({"ok": True, "doctors": docs})


@app.route("/api/doctors", methods=["POST"])
@require_role(["admin"])
def create_doctor():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name") or "").strip()
    specialty = str(data.get("specialty") or "").strip()
    chamber = str(data.get("chamber") or "Dhaka - Shyamoli").strip()

    if not name or not specialty:
        return jsonify({"ok": False, "error": "Doctor name and specialty are required."}), 400

    with get_db() as conn:
        cur = conn.execute(
            "INSERT INTO doctors (name, specialty, chamber, active, added_by_admin) VALUES (?, ?, ?, 1, 1)",
            (name, specialty, chamber),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM doctors WHERE id = ?", (cur.lastrowid,)).fetchone()
        return jsonify({
            "ok": True,
            "doctor": {
                "id": row["id"],
                "name": row["name"],
                "specialty": row["specialty"],
                "chamber": row["chamber"],
                "active": bool(row["active"]),
                "addedByAdmin": True,
            },
        }), 201


@app.route("/api/doctors/<int:doc_id>/toggle", methods=["PATCH"])
@require_role(["admin"])
def toggle_doctor(doc_id):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM doctors WHERE id = ?", (doc_id,)).fetchone()
        if not row:
            return jsonify({"ok": False, "error": "Doctor not found."}), 404
        next_active = 0 if row["active"] else 1
        conn.execute("UPDATE doctors SET active = ? WHERE id = ?", (next_active, doc_id))
        conn.commit()
        return jsonify({"ok": True, "id": doc_id, "active": bool(next_active)})


@app.route("/api/doctors/<int:doc_id>", methods=["DELETE"])
@require_role(["admin"])
def delete_doctor(doc_id):
    with get_db() as conn:
        conn.execute("DELETE FROM doctors WHERE id = ?", (doc_id,))
        conn.commit()
        return jsonify({"ok": True, "id": doc_id})


@app.route("/api/slots", methods=["GET"])
def get_slots():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM slot_roster").fetchall()
        roster = {}
        for r in rows:
            roster[r["slot_time"]] = {
                "doctor": r["doctor_name"],
                "specialty": r["specialty"],
                "chamber": r["chamber"],
                "exp": r["exp"],
                "rating": r["rating"],
            }
        return jsonify({"ok": True, "roster": roster})


@app.route("/api/slots", methods=["PUT"])
@require_role(["admin"])
def update_slot():
    data = request.get_json(silent=True) or {}
    slot_time = str(data.get("slot_time") or "").strip()
    doctor = str(data.get("doctor") or "").strip()
    specialty = str(data.get("specialty") or "Specialist").strip()
    chamber = str(data.get("chamber") or "Dhaka - Shyamoli").strip()

    if not slot_time or not doctor:
        return jsonify({"ok": False, "error": "slot_time and doctor are required."}), 400

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO slot_roster (slot_time, doctor_name, specialty, chamber)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(slot_time) DO UPDATE SET
                doctor_name = excluded.doctor_name,
                specialty = excluded.specialty,
                chamber = excluded.chamber
            """,
            (slot_time, doctor, specialty, chamber),
        )
        conn.commit()
        return jsonify({"ok": True})


@app.route("/api/slots/reset", methods=["POST"])
@require_role(["admin"])
def reset_slots():
    with get_db() as conn:
        for s in DEFAULT_SLOTS:
            conn.execute(
                """
                UPDATE slot_roster
                SET doctor_name = ?, specialty = ?, chamber = ?, exp = ?, rating = ?
                WHERE slot_time = ?
                """,
                (s[1], s[2], s[3], s[4], s[5], s[0]),
            )
        conn.commit()
        return jsonify({"ok": True})


@app.route("/api/appointments", methods=["GET"])
def get_appointments():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM appointments ORDER BY id DESC").fetchall()
        return jsonify({"ok": True, "appointments": [dict(r) for r in rows]})


@app.route("/api/appointments", methods=["POST"])
@require_role(["admin", "doctor", "patient"])
def create_appointment():
    data = request.get_json(silent=True) or {}
    patient_name = str(data.get("patient_name") or "Swagoto").strip()
    doctor_name = str(data.get("doctor_name") or "").strip()
    slot_time = str(data.get("slot_time") or "").strip()
    location = str(data.get("location") or "Dhaka - Shyamoli").strip()

    if not doctor_name or not slot_time:
        return jsonify({"ok": False, "error": "doctor_name and slot_time are required."}), 400

    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO appointments (patient_name, doctor_name, slot_time, location, status)
            VALUES (?, ?, ?, ?, 'Confirmed')
            """,
            (patient_name, doctor_name, slot_time, location),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM appointments WHERE id = ?", (cur.lastrowid,)).fetchone()
        return jsonify({"ok": True, "appointment": dict(row)}), 201


@app.route("/api/rooms", methods=["GET"])
def get_rooms():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM rooms").fetchall()
        return jsonify({"ok": True, "rooms": [dict(r) for r in rows]})


@app.route("/api/rooms/<room_id>", methods=["PATCH"])
@require_role(["admin"])
def update_room(room_id):
    data = request.get_json(silent=True) or {}
    with get_db() as conn:
        row = conn.execute("SELECT * FROM rooms WHERE id = ?", (room_id,)).fetchone()
        if not row:
            return jsonify({"ok": False, "error": "Room not found."}), 404
        raw_avail = data.get("available", row["available"])
        next_avail = max(0, min(int(row["total"]), int(raw_avail)))
        conn.execute("UPDATE rooms SET available = ? WHERE id = ?", (next_avail, room_id))
        conn.commit()
        return jsonify({"ok": True, "room": {"id": row["id"], "name": row["name"], "available": next_avail, "total": row["total"]}})


@app.route("/api/inventory", methods=["GET"])
def get_inventory():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM inventory").fetchall()
        return jsonify({"ok": True, "inventory": [dict(r) for r in rows]})


@app.route("/api/inventory/<item_id>", methods=["PATCH"])
@require_role(["admin"])
def update_inventory(item_id):
    data = request.get_json(silent=True) or {}
    with get_db() as conn:
        row = conn.execute("SELECT * FROM inventory WHERE id = ?", (item_id,)).fetchone()
        if not row:
            return jsonify({"ok": False, "error": "Inventory item not found."}), 404
        raw_stock = data.get("stock", row["stock"])
        next_stock = max(0, int(raw_stock))
        conn.execute("UPDATE inventory SET stock = ? WHERE id = ?", (next_stock, item_id))
        conn.commit()
        return jsonify({"ok": True, "item": {"id": row["id"], "name": row["name"], "category": row["category"], "stock": next_stock}})


if __name__ == "__main__":
    init_db()
    port = int(os.environ.get("PORT", "8000"))
    app.run(host="0.0.0.0", port=port, debug=False)
