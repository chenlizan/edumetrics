"""Private student growth entries, independent of teacher records."""
from alembic import op
import sqlalchemy as sa

revision = 'n09de3760318'
down_revision = 'm98cd2659207'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('personal_growth_entries',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('owner_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('student_id', sa.String(36), sa.ForeignKey('students.id'), nullable=False),
        sa.Column('initial_hash', sa.String(64), nullable=False),
        sa.Column('kind', sa.String(20), nullable=False),
        sa.Column('title', sa.String(100), nullable=False),
        sa.Column('occurred_on', sa.String(10), nullable=False),
        sa.Column('category', sa.String(20), nullable=False),
        sa.Column('body', sa.Text(), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('deleted', sa.Boolean(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False))
    op.create_index('ix_personal_growth_owner_date', 'personal_growth_entries', ['owner_id','student_id','occurred_on'])


def downgrade():
    op.drop_table('personal_growth_entries')
