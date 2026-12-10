"""
MakeSite AI - Database and Training Data Storage Engine.

Runs on Postgres when DATABASE_URL (or POSTGRES_URL) is set - e.g. Neon on
Vercel - and on a local SQLite file otherwise, so local development needs no
setup. All queries are written once with `?` placeholders; the thin adapter
below translates them for Postgres.

Handles:
- User accounts & secure authentication (PBKDF2-HMAC-SHA256)
- User sessions & token management
- Saved website projects & history
- User prompt logging for future AI fine-tuning & training datasets
"""

import os
import json
import sqlite3
import hashlib
import secrets
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Optional, List, Dict, Any

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
# On Vercel the code folder is read-only; without Postgres, fall back to /tmp
# (temporary: data resets when the function instance is recycled).
_DEFAULT_DB = "/tmp/makesite.db" if os.getenv("VERCEL") else os.path.join(BASE_DIR, "makesite.db")
DB_PATH = os.getenv("MAKESITE_DB_PATH", _DEFAULT_DB)
DATABASE_URL = os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL") or ""
IS_POSTGRES = DATABASE_URL.startswith(("postgres://", "postgresql://"))

if IS_POSTGRES:
    import psycopg
    from psycopg.rows import dict_row

    IntegrityError = (sqlite3.IntegrityError, psycopg.IntegrityError)
else:
    IntegrityError = (sqlite3.IntegrityError,)


class _Cursor:
    """Wraps a DB-API cursor so `?` queries and `lastrowid` work on both engines."""

    def __init__(self, raw):
        self._raw = raw
        self.lastrowid = None

    def execute(self, sql: str, params=(), returning_id: bool = False):
        if IS_POSTGRES:
            sql = sql.replace("?", "%s")
            if returning_id:
                sql = sql.rstrip().rstrip(";") + " RETURNING id"
        self._raw.execute(sql, tuple(params))
        if returning_id:
            self.lastrowid = self._raw.fetchone()["id"] if IS_POSTGRES else self._raw.lastrowid
        return self

    def fetchone(self):
        return self._raw.fetchone()

    def fetchall(self):
        return self._raw.fetchall()

    @property
    def rowcount(self):
        return self._raw.rowcount


class _Connection:
    def __init__(self, raw):
        self._raw = raw

    def cursor(self):
        return _Cursor(self._raw.cursor())

    def commit(self):
        self._raw.commit()


def _connect():
    if IS_POSTGRES:
        return psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=10)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def get_db_connection():
    """Opens a connection, commits on success, rolls back on error, always closes."""
    raw = _connect()
    try:
        yield _Connection(raw)
        raw.commit()
    except Exception:
        raw.rollback()
        raise
    finally:
        raw.close()


_ID = "BIGSERIAL PRIMARY KEY" if IS_POSTGRES else "INTEGER PRIMARY KEY AUTOINCREMENT"
_NOCASE = "" if IS_POSTGRES else " COLLATE NOCASE"  # emails are lower-cased before storing


def init_db():
    """Initializes tables and indexes if they do not already exist."""
    with get_db_connection() as conn:
        cursor = conn.cursor()

        # 1. Users Table
        cursor.execute(f"""
            CREATE TABLE IF NOT EXISTS users (
                id {_ID},
                email TEXT UNIQUE NOT NULL{_NOCASE},
                name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
        """)

        # 2. User Sessions Table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS user_sessions (
                token TEXT PRIMARY KEY,
                user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            );
        """)

        # 3. Saved Projects / History Table
        cursor.execute(f"""
            CREATE TABLE IF NOT EXISTS saved_projects (
                id {_ID},
                user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                category TEXT,
                location TEXT,
                template_id TEXT NOT NULL,
                business_data TEXT NOT NULL,
                website_content TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
        """)

        # 4. Training Prompts Table (Stores all user prompts & AI outputs for future training)
        cursor.execute(f"""
            CREATE TABLE IF NOT EXISTS training_prompts (
                id {_ID},
                user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
                request_id TEXT,
                prompt_type TEXT NOT NULL,
                prompt_text TEXT NOT NULL,
                meta_data TEXT,
                output_data TEXT,
                is_successful INTEGER DEFAULT 1,
                created_at TEXT NOT NULL
            );
        """)

        # Indexes for fast lookups
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_saved_projects_user ON saved_projects(user_id);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_saved_projects_updated ON saved_projects(updated_at DESC);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_training_prompts_type ON training_prompts(prompt_type);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_training_prompts_user ON training_prompts(user_id);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_training_prompts_time ON training_prompts(created_at DESC);")

        conn.commit()


# Auto-initialize database on module import
init_db()


# ---------------------------------------------------------------------------
# Password & Auth Helpers
# ---------------------------------------------------------------------------

def hash_password(password: str, salt: Optional[str] = None) -> tuple[str, str]:
    """Generates salt and hashes password with PBKDF2-HMAC-SHA256 (100,000 rounds)."""
    if not salt:
        salt = secrets.token_hex(16)
    key = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        100000
    )
    return key.hex(), salt


def verify_password(password: str, salt: str, password_hash: str) -> bool:
    """Verifies a plain password against the stored salt and hash."""
    expected_hash, _ = hash_password(password, salt)
    return secrets.compare_digest(expected_hash, password_hash)


def create_user(email: str, name: str, password: str) -> dict:
    """Creates a new user record. Raises ValueError if email is already taken."""
    clean_email = email.strip().lower()
    clean_name = name.strip()
    if not clean_email or "@" not in clean_email:
        raise ValueError("Invalid email address format.")
    if len(password) < 6:
        raise ValueError("Password must be at least 6 characters long.")

    pwd_hash, salt = hash_password(password)
    now_iso = datetime.now(timezone.utc).isoformat()

    with get_db_connection() as conn:
        cursor = conn.cursor()
        try:
            cursor.execute("""
                INSERT INTO users (email, name, password_hash, salt, created_at)
                VALUES (?, ?, ?, ?, ?)
            """, (clean_email, clean_name, pwd_hash, salt, now_iso), returning_id=True)
            conn.commit()
            user_id = cursor.lastrowid
            return {
                "id": user_id,
                "email": clean_email,
                "name": clean_name,
                "created_at": now_iso
            }
        except IntegrityError:
            raise ValueError(f"An account with email '{clean_email}' already exists.")


def authenticate_user(email: str, password: str) -> Optional[dict]:
    """Checks credentials and returns user dict if valid, else None."""
    clean_email = email.strip().lower()
    with get_db_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE email = ?", (clean_email,))
        row = cursor.fetchone()
        if not row:
            return None

        if verify_password(password, row["salt"], row["password_hash"]):
            return {
                "id": row["id"],
                "email": row["email"],
                "name": row["name"],
                "created_at": row["created_at"]
            }
    return None


def create_session(user_id: int, days_valid: int = 30) -> str:
    """Generates an opaque session token and stores it in the database."""
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    expires = now + timedelta(days=days_valid)

    with get_db_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO user_sessions (token, user_id, created_at, expires_at)
            VALUES (?, ?, ?, ?)
        """, (token, user_id, now.isoformat(), expires.isoformat()))
        conn.commit()

    return token


def get_user_by_token(token: str) -> Optional[dict]:
    """Looks up active session and returns user dict if valid and unexpired."""
    if not token:
        return None

    now_iso = datetime.now(timezone.utc).isoformat()
    with get_db_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT u.id, u.email, u.name, u.created_at, s.expires_at
            FROM user_sessions s
            JOIN users u ON s.user_id = u.id
            WHERE s.token = ? AND s.expires_at > ?
        """, (token, now_iso))
        row = cursor.fetchone()
        if not row:
            return None

        return {
            "id": row["id"],
            "email": row["email"],
            "name": row["name"],
            "created_at": row["created_at"]
        }


def delete_session(token: str):
    """Logs out by deleting session token."""
    with get_db_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM user_sessions WHERE token = ?", (token,))
        conn.commit()


# ---------------------------------------------------------------------------
# Project History Management
# ---------------------------------------------------------------------------

def save_project(
    user_id: int,
    title: str,
    category: Optional[str],
    location: Optional[str],
    template_id: str,
    business_data: dict,
    website_content: dict
) -> dict:
    """
    Saves or updates a project in user's history.
    If a project with the same title already exists for this user, it updates it.
    Otherwise, creates a new entry.
    """
    now_iso = datetime.now(timezone.utc).isoformat()
    b_data_str = json.dumps(business_data, ensure_ascii=False)
    w_content_str = json.dumps(website_content, ensure_ascii=False)

    with get_db_connection() as conn:
        cursor = conn.cursor()

        # Check if project with same title exists for this user
        cursor.execute("""
            SELECT id FROM saved_projects WHERE user_id = ? AND title = ?
        """, (user_id, title))
        existing = cursor.fetchone()

        if existing:
            project_id = existing["id"]
            cursor.execute("""
                UPDATE saved_projects
                SET category = ?, location = ?, template_id = ?,
                    business_data = ?, website_content = ?, updated_at = ?
                WHERE id = ?
            """, (category, location, template_id, b_data_str, w_content_str, now_iso, project_id))
        else:
            cursor.execute("""
                INSERT INTO saved_projects (
                    user_id, title, category, location, template_id,
                    business_data, website_content, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                user_id, title, category, location, template_id,
                b_data_str, w_content_str, now_iso, now_iso
            ), returning_id=True)
            project_id = cursor.lastrowid

        conn.commit()

        return {
            "id": project_id,
            "user_id": user_id,
            "title": title,
            "category": category,
            "location": location,
            "template_id": template_id,
            "business_data": business_data,
            "website_content": website_content,
            "created_at": now_iso,
            "updated_at": now_iso
        }


def get_user_projects(user_id: int) -> List[dict]:
    """Retrieves all saved projects for a user, sorted by most recently updated."""
    with get_db_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT id, user_id, title, category, location, template_id,
                   business_data, website_content, created_at, updated_at
            FROM saved_projects
            WHERE user_id = ?
            ORDER BY updated_at DESC
        """, (user_id,))
        rows = cursor.fetchall()

        projects = []
        for r in rows:
            try:
                b_data = json.loads(r["business_data"])
            except Exception:
                b_data = {}
            try:
                w_content = json.loads(r["website_content"])
            except Exception:
                w_content = {}

            projects.append({
                "id": r["id"],
                "user_id": r["user_id"],
                "title": r["title"],
                "category": r["category"],
                "location": r["location"],
                "template_id": r["template_id"],
                "business_data": b_data,
                "website_content": w_content,
                "created_at": r["created_at"],
                "updated_at": r["updated_at"]
            })
        return projects


def get_project_by_id(project_id: int, user_id: int) -> Optional[dict]:
    """Fetches a specific project belonging to user_id."""
    with get_db_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT id, user_id, title, category, location, template_id,
                   business_data, website_content, created_at, updated_at
            FROM saved_projects
            WHERE id = ? AND user_id = ?
        """, (project_id, user_id))
        r = cursor.fetchone()
        if not r:
            return None

        return {
            "id": r["id"],
            "user_id": r["user_id"],
            "title": r["title"],
            "category": r["category"],
            "location": r["location"],
            "template_id": r["template_id"],
            "business_data": json.loads(r["business_data"]),
            "website_content": json.loads(r["website_content"]),
            "created_at": r["created_at"],
            "updated_at": r["updated_at"]
        }


def delete_project(project_id: int, user_id: int) -> bool:
    """Deletes a user's project by ID."""
    with get_db_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            DELETE FROM saved_projects WHERE id = ? AND user_id = ?
        """, (project_id, user_id))
        conn.commit()
        return cursor.rowcount > 0


# ---------------------------------------------------------------------------
# Training Prompt Logging (Dataset Collection for Future AI Fine-Tuning)
# ---------------------------------------------------------------------------

def log_training_prompt(
    prompt_type: str,
    prompt_text: str,
    user_id: Optional[int] = None,
    request_id: Optional[str] = None,
    meta_data: Optional[dict] = None,
    output_data: Optional[dict] = None,
    is_successful: bool = True
) -> int:
    """
    Persists user input prompts and AI responses for model training datasets.
    Can be logged anonymously (user_id=None) or linked to an authenticated user.
    """
    now_iso = datetime.now(timezone.utc).isoformat()
    meta_str = json.dumps(meta_data, ensure_ascii=False) if meta_data else None
    out_str = json.dumps(output_data, ensure_ascii=False) if output_data else None

    with get_db_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO training_prompts (
                user_id, request_id, prompt_type, prompt_text,
                meta_data, output_data, is_successful, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            user_id, request_id, prompt_type, prompt_text.strip(),
            meta_str, out_str, 1 if is_successful else 0, now_iso
        ), returning_id=True)
        conn.commit()
        return cursor.lastrowid


def get_training_prompts(
    limit: int = 100,
    offset: int = 0,
    prompt_type: Optional[str] = None,
    successful_only: bool = True
) -> List[dict]:
    """Retrieves logged training prompts for export or dataset review."""
    with get_db_connection() as conn:
        cursor = conn.cursor()
        query = "SELECT * FROM training_prompts WHERE 1=1"
        params: list[Any] = []

        if prompt_type:
            query += " AND prompt_type = ?"
            params.append(prompt_type)
        if successful_only:
            query += " AND is_successful = 1"

        query += " ORDER BY id DESC LIMIT ? OFFSET ?"
        params.extend([limit, offset])

        cursor.execute(query, params)
        rows = cursor.fetchall()

        results = []
        for r in rows:
            results.append({
                "id": r["id"],
                "user_id": r["user_id"],
                "request_id": r["request_id"],
                "prompt_type": r["prompt_type"],
                "prompt_text": r["prompt_text"],
                "meta_data": json.loads(r["meta_data"]) if r["meta_data"] else None,
                "output_data": json.loads(r["output_data"]) if r["output_data"] else None,
                "is_successful": bool(r["is_successful"]),
                "created_at": r["created_at"]
            })
        return results


def get_training_stats() -> dict:
    """Returns analytics on collected prompts."""
    with get_db_connection() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT COUNT(*) as total FROM training_prompts")
        total = cursor.fetchone()["total"]

        cursor.execute("SELECT COUNT(*) as success FROM training_prompts WHERE is_successful = 1")
        success_count = cursor.fetchone()["success"]

        cursor.execute("""
            SELECT prompt_type, COUNT(*) as count
            FROM training_prompts
            GROUP BY prompt_type
        """)
        type_counts = {r["prompt_type"]: r["count"] for r in cursor.fetchall()}

        return {
            "total_prompts": total,
            "successful_prompts": success_count,
            "breakdown_by_type": type_counts
        }
