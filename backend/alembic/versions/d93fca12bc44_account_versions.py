"""Account versions for settings management."""
from alembic import op
import sqlalchemy as sa
revision = "d93fca12bc44"
down_revision = "a5baaedd3f30"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("users") as batch:
        batch.add_column(sa.Column("version", sa.Integer(), nullable=False, server_default="1"))


def downgrade():
    with op.batch_alter_table("users") as batch:
        batch.drop_column("version")
