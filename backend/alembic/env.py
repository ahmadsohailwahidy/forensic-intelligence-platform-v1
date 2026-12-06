from alembic import context

from forensight.config import Config
from forensight.database import engine_for
from forensight.models import Base


config = Config.from_env()
config.data_dir.mkdir(parents=True, exist_ok=True)

if context.is_offline_mode():
    context.configure(url=config.database_url, target_metadata=Base.metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    with engine_for(config.database_url).connect() as connection:
        context.configure(connection=connection, target_metadata=Base.metadata)
        with context.begin_transaction():
            context.run_migrations()
