"""unique student ownership

Revision ID: a5baaedd3f30
Revises: 7ccab5eb0733
"""
from alembic import op
import sqlalchemy as sa

revision = 'a5baaedd3f30'
down_revision = '7ccab5eb0733'
branch_labels = None
depends_on = None

def upgrade():
    with op.batch_alter_table('intervention_cases') as batch:
        batch.create_unique_constraint('uq_cases_student_id', ['student_id'])
    with op.batch_alter_table('users') as batch:
        batch.create_unique_constraint('uq_users_student_id', ['student_id'])

def downgrade():
    with op.batch_alter_table('users') as batch:
        batch.drop_constraint('uq_users_student_id', type_='unique')
    with op.batch_alter_table('intervention_cases') as batch:
        batch.drop_constraint('uq_cases_student_id', type_='unique')
