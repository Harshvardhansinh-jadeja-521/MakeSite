"""Admin API: key required, overview/users/projects/prompts, deletes. SQLite or DATABASE_URL."""
import os
import secrets
import tempfile

if not (os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL")):
    os.environ["MAKESITE_DB_PATH"] = os.path.join(tempfile.mkdtemp(), "admin.db")
ADMIN_KEY = secrets.token_urlsafe(18)
os.environ["ADMIN_KEY"] = ADMIN_KEY

from fastapi.testclient import TestClient  # noqa: E402
import main  # noqa: E402

c = TestClient(main.app)
A = {"X-Admin-Key": ADMIN_KEY}


def test_all():
    assert c.get("/admin/overview").status_code == 401
    assert c.get("/admin/overview", headers={"X-Admin-Key": "nope-nope-nope"}).status_code == 401
    assert c.get("/training-prompts/export").status_code == 401
    print("  [OK] admin + training export reject missing/wrong key")

    email = f"admin-test-{secrets.token_hex(3)}@example.com"
    r = c.post("/auth/register", json={"email": email, "name": "Admin Test", "password": secrets.token_urlsafe(10)})
    tok = r.json()["token"]
    c.post("/projects/save", headers={"Authorization": f"Bearer {tok}"}, json={
        "title": "Cafe One", "category": "Cafe", "location": "Pune", "template_id": "warm-artisan",
        "business_data": {"business_name": "Cafe One"}, "website_content": {"hero_title": "Hi"}})

    o = c.get("/admin/overview", headers=A).json()
    assert o["users"] >= 1 and o["projects"] >= 1 and o["templates"], o
    users = c.get("/admin/users", params={"q": email}, headers=A).json()["users"]
    assert len(users) == 1 and users[0]["project_count"] == 1 and "password_hash" not in users[0], users
    projects = c.get("/admin/projects", params={"q": email}, headers=A).json()["projects"]
    assert len(projects) == 1 and projects[0]["owner_email"] == email
    detail = c.get(f"/admin/projects/{projects[0]['id']}", headers=A).json()
    assert detail["business_data"]["business_name"] == "Cafe One"
    assert "prompts" in c.get("/admin/prompts", headers=A).json()
    assert c.get("/training-prompts/stats", headers=A).status_code == 200
    print("  [OK] overview, users, projects, project detail, prompts")

    assert c.delete(f"/admin/projects/{projects[0]['id']}", headers=A).status_code == 200
    assert c.delete(f"/admin/users/{users[0]['id']}", headers=A).status_code == 200
    assert c.get("/admin/users", params={"q": email}, headers=A).json()["users"] == []
    assert c.get("/auth/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 401
    print("  [OK] delete project, delete user (sessions revoked)")
    print("\nADMIN TESTS PASSED")


if __name__ == "__main__":
    test_all()
