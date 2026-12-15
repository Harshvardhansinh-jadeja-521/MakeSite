"""
MakeSite admin API.

Every endpoint requires the `X-Admin-Key` header to match the ADMIN_KEY
environment variable. If ADMIN_KEY is not set, the admin API is disabled.
The admin page lives at /admin521 in the frontend; the URL alone grants nothing.
"""
import os
import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request

from database import get_db_connection, get_training_prompts, get_training_stats

MIN_KEY_LENGTH = 12


def require_admin(request: Request) -> None:
    expected = (os.getenv("ADMIN_KEY") or "").strip()
    if len(expected) < MIN_KEY_LENGTH:
        raise HTTPException(status_code=503, detail="Admin panel is disabled. Set ADMIN_KEY (12+ characters) on the server.")
    given = (request.headers.get("X-Admin-Key") or "").strip()
    if not given or not secrets.compare_digest(given.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Wrong admin key.")


router = APIRouter(prefix="/admin", tags=["Admin"], dependencies=[Depends(require_admin)])


def _like(q: Optional[str]) -> str:
    return f"%{(q or '').strip().lower()}%"


@router.get("/check")
def check():
    return {"ok": True}


@router.get("/overview")
def overview():
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    with get_db_connection() as conn:
        cur = conn.cursor()
        count = lambda sql, p=(): cur.execute(sql, p).fetchone()["n"]  # noqa: E731
        users = count("SELECT COUNT(*) AS n FROM users")
        projects = count("SELECT COUNT(*) AS n FROM saved_projects")
        new_users = count("SELECT COUNT(*) AS n FROM users WHERE created_at >= ?", (week_ago,))
        new_projects = count("SELECT COUNT(*) AS n FROM saved_projects WHERE created_at >= ?", (week_ago,))
        prompts_week = count("SELECT COUNT(*) AS n FROM training_prompts WHERE created_at >= ?", (week_ago,))
        templates = cur.execute(
            "SELECT template_id, COUNT(*) AS n FROM saved_projects GROUP BY template_id ORDER BY n DESC"
        ).fetchall()
        recent = cur.execute(
            "SELECT id, email, name, created_at FROM users ORDER BY created_at DESC LIMIT 5"
        ).fetchall()
    stats = get_training_stats()
    return {
        "users": users,
        "projects": projects,
        "new_users_7d": new_users,
        "new_projects_7d": new_projects,
        "prompts_7d": prompts_week,
        "prompts": stats,
        "templates": [{"template_id": r["template_id"], "count": r["n"]} for r in templates],
        "recent_users": [dict(r) for r in recent],
    }


@router.get("/users")
def list_users(q: Optional[str] = None, limit: int = 100, offset: int = 0):
    with get_db_connection() as conn:
        rows = conn.cursor().execute(
            """
            SELECT u.id, u.email, u.name, u.created_at,
                   COUNT(p.id) AS project_count, MAX(p.updated_at) AS last_active
            FROM users u
            LEFT JOIN saved_projects p ON p.user_id = u.id
            WHERE LOWER(u.email) LIKE ? OR LOWER(u.name) LIKE ?
            GROUP BY u.id, u.email, u.name, u.created_at
            ORDER BY u.created_at DESC
            LIMIT ? OFFSET ?
            """,
            (_like(q), _like(q), min(limit, 500), max(offset, 0)),
        ).fetchall()
    return {"users": [dict(r) for r in rows]}


@router.delete("/users/{user_id}")
def delete_user(user_id: int):
    with get_db_connection() as conn:
        cur = conn.cursor()
        # Explicit deletes so this works even where foreign keys aren't enforced
        cur.execute("DELETE FROM user_sessions WHERE user_id = ?", (user_id,))
        cur.execute("DELETE FROM saved_projects WHERE user_id = ?", (user_id,))
        cur.execute("UPDATE training_prompts SET user_id = NULL WHERE user_id = ?", (user_id,))
        cur.execute("DELETE FROM users WHERE id = ?", (user_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="User not found.")
    return {"success": True}


@router.get("/projects")
def list_projects(q: Optional[str] = None, limit: int = 100, offset: int = 0):
    with get_db_connection() as conn:
        rows = conn.cursor().execute(
            """
            SELECT p.id, p.title, p.category, p.location, p.template_id,
                   p.created_at, p.updated_at, u.email AS owner_email
            FROM saved_projects p
            JOIN users u ON u.id = p.user_id
            WHERE LOWER(p.title) LIKE ? OR LOWER(COALESCE(p.category, '')) LIKE ?
               OR LOWER(COALESCE(p.location, '')) LIKE ? OR LOWER(u.email) LIKE ?
            ORDER BY p.updated_at DESC
            LIMIT ? OFFSET ?
            """,
            (_like(q), _like(q), _like(q), _like(q), min(limit, 500), max(offset, 0)),
        ).fetchall()
    return {"projects": [dict(r) for r in rows]}


@router.get("/projects/{project_id}")
def get_project(project_id: int):
    with get_db_connection() as conn:
        r = conn.cursor().execute(
            """
            SELECT p.*, u.email AS owner_email FROM saved_projects p
            JOIN users u ON u.id = p.user_id WHERE p.id = ?
            """,
            (project_id,),
        ).fetchone()
    if not r:
        raise HTTPException(status_code=404, detail="Project not found.")
    d = dict(r)
    for k in ("business_data", "website_content"):
        try:
            d[k] = json.loads(d[k])
        except Exception:
            pass
    return d


@router.delete("/projects/{project_id}")
def delete_project(project_id: int):
    with get_db_connection() as conn:
        cur = conn.cursor()
        cur.execute("DELETE FROM saved_projects WHERE id = ?", (project_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Project not found.")
    return {"success": True}


@router.get("/prompts")
def list_prompts(prompt_type: Optional[str] = None, include_failed: bool = True, limit: int = 50, offset: int = 0):
    return {
        "prompts": get_training_prompts(
            limit=min(limit, 500), offset=max(offset, 0), prompt_type=prompt_type or None,
            successful_only=not include_failed,
        )
    }
