"""
Exercises the database layer end to end through the API: register, duplicate
email, login, session lookup, save/update/list/delete projects, prompt logging.

Runs against SQLite by default, or Postgres when DATABASE_URL is set:
    python test_database.py
    DATABASE_URL=postgresql://... python test_database.py
"""
import os
import secrets
import tempfile

if not (os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL")):
    os.environ["MAKESITE_DB_PATH"] = os.path.join(tempfile.mkdtemp(), "test.db")

from fastapi.testclient import TestClient  # noqa: E402
import database  # noqa: E402
import main  # noqa: E402

client = TestClient(main.app)


def test_all():
    engine = "Postgres" if database.IS_POSTGRES else "SQLite"
    print(f"--- Database layer on {engine} ---")

    email = f"db-test-{secrets.token_hex(4)}@example.com"
    password = secrets.token_urlsafe(12)

    r = client.post("/auth/register", json={"email": email.upper(), "name": "DB Test", "password": password})
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    user_id = r.json()["user"]["id"]
    assert isinstance(user_id, int) and user_id > 0
    print("  [OK] register returns id", user_id)

    r = client.post("/auth/register", json={"email": email, "name": "Dup", "password": password})
    assert r.status_code in (400, 409), f"duplicate email should fail: {r.status_code} {r.text}"
    print("  [OK] duplicate email rejected")

    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    r = client.post("/auth/login", json={"email": email, "password": password + "x"})
    assert r.status_code == 401, r.text
    print("  [OK] login good/bad password")

    h = {"Authorization": f"Bearer {token}"}
    r = client.get("/auth/me", headers=h)
    assert r.status_code == 200 and r.json()["user"]["email"] == email, r.text
    print("  [OK] session lookup")

    project = {
        "title": "Bean & Bloom",
        "category": "Cafe",
        "location": "Pune",
        "template_id": "warm-artisan",
        "business_data": {"business_name": "Bean & Bloom", "products": ["Espresso"]},
        "website_content": {"hero_title": "Coffee", "services": []},
    }
    r = client.post("/projects/save", json=project, headers=h)
    assert r.status_code == 200, r.text
    pid = r.json()["id"]
    assert isinstance(pid, int) and pid > 0
    project["website_content"]["hero_title"] = "Better coffee"
    r = client.post("/projects/save", json=project, headers=h)
    assert r.status_code == 200 and r.json()["id"] == pid, r.text
    r = client.get("/projects", headers=h)
    items = r.json()["projects"]
    assert len(items) == 1 and items[0]["website_content"]["hero_title"] == "Better coffee", items
    print("  [OK] save, update-by-title, list")

    r = client.delete(f"/projects/{pid}", headers=h)
    assert r.status_code == 200, r.text
    assert client.get("/projects", headers=h).json()["projects"] == []
    print("  [OK] delete project")

    log_id = database.log_training_prompt("test", "hello", user_id=user_id, meta_data={"a": 1})
    assert isinstance(log_id, int) and log_id > 0
    stats = database.get_training_stats()
    assert stats["total_prompts"] >= 1
    print("  [OK] training prompt log + stats")

    r = client.post("/auth/logout", headers=h)
    assert client.get("/auth/me", headers=h).status_code == 401
    print("  [OK] logout invalidates session")

    print(f"\nDATABASE TESTS PASSED ON {engine}")


if __name__ == "__main__":
    test_all()
