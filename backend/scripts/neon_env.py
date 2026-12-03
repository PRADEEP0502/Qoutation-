"""Turn the Neon variables in .env.local (written by `neon env pull`) into the backend's JDBC settings.

    python backend/scripts/neon_env.py            # prints the variable NAMES and writes backend/.env.neon (git-ignored)

Neon's own advice: app traffic goes through the pooled (-pooler) URL, migrations use the direct one.
  DB_URL / DB_USER / DB_PASSWORD         -> pooled; prepareThreshold=0 because PgBouncer runs in transaction mode
  SPRING_FLYWAY_URL / _USER / _PASSWORD  -> direct, used only by Flyway
"""
import pathlib
import sys
import urllib.parse

root = pathlib.Path(__file__).resolve().parents[2]
env = {}
for line in (root / ".env.local").read_text().splitlines():
    if "=" in line and not line.startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
try:
    pooled, direct = urllib.parse.urlparse(env["DATABASE_URL"]), urllib.parse.urlparse(env["DATABASE_URL_UNPOOLED"])
except KeyError as e:
    sys.exit(f"{e} missing in .env.local; run `neon env pull` first")


def jdbc(u, extra=""):
    return f"jdbc:postgresql://{u.hostname}:{u.port or 5432}{u.path}?sslmode=require{extra}"


out = {
    "DB_URL": jdbc(pooled, "&prepareThreshold=0"), "DB_USER": urllib.parse.unquote(pooled.username), "DB_PASSWORD": urllib.parse.unquote(pooled.password),
    "SPRING_FLYWAY_URL": jdbc(direct), "SPRING_FLYWAY_USER": urllib.parse.unquote(direct.username), "SPRING_FLYWAY_PASSWORD": urllib.parse.unquote(direct.password),
}
(root / "backend" / ".env.neon").write_text("".join(f"{k}='{v}'\n" for k, v in out.items()))
print("wrote backend/.env.neon with:", ", ".join(out))
