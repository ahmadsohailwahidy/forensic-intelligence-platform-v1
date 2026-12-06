"""Migrate and start a local ForenSight laboratory."""
import argparse
import os
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--demo", action="store_true", help="Enable the three preconfigured local teaching accounts.")
    parser.add_argument("--port", type=int, default=3000)
    args = parser.parse_args()
    if args.demo:
        os.environ["FORENSIGHT_DEMO"] = "1"
    os.environ.setdefault("MPLCONFIGDIR", str(ROOT / "data" / "matplotlib"))

    sys.path.insert(0, str(ROOT / "backend"))
    from alembic import command
    from alembic.config import Config as MigrationConfig
    import uvicorn

    from forensight.bootstrap import seed
    from forensight.config import Config

    config = Config.from_env()
    if not config.frontend_dir.joinpath("index.html").is_file():
        parser.error("The frontend build is missing. Run npm ci and npm run build first.")
    command.upgrade(MigrationConfig(str(ROOT / "backend" / "alembic.ini")), "head")
    seed(config)
    uvicorn.run("forensight.main:app", host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()
