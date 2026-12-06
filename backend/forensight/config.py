import os
from dataclasses import dataclass
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "assets"
MAX_UPLOAD = 32 * 1024 * 1024


@dataclass(frozen=True)
class Config:
    database_url: str
    data_dir: Path
    frontend_dir: Path = ROOT / "frontend" / "dist"
    demo: bool = False
    secure_cookie: bool = False
    session_hours: int = 8

    @classmethod
    def from_env(cls):
        data_dir = Path(os.getenv("FORENSIGHT_DATA_DIR", str(ROOT / "data"))).resolve()
        return cls(
            database_url=os.getenv("FORENSIGHT_DATABASE_URL") or "sqlite:///" + (data_dir / "forensight.sqlite3").as_posix(),
            data_dir=data_dir,
            demo=os.getenv("FORENSIGHT_DEMO") == "1",
            secure_cookie=os.getenv("FORENSIGHT_SECURE_COOKIE") == "1",
        )
