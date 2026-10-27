"""Persist school ownership types while preserving existing schools."""
from alembic import op
import sqlalchemy as sa

revision = "v17eacb6532f"
down_revision = "u16d9cba421e"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("schools") as batch:
        batch.add_column(sa.Column("school_type", sa.String(20), nullable=True))
        batch.create_check_constraint("ck_schools_type", "school_type IS NULL OR school_type IN ('公办', '民办', '其他')")
        batch.create_index("ix_schools_region_type", ["region_id", "school_type"])


def downgrade():
    with op.batch_alter_table("schools") as batch:
        batch.drop_index("ix_schools_region_type")
        batch.drop_constraint("ck_schools_type", type_="check")
        batch.drop_column("school_type")
