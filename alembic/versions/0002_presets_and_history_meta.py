"""user presets and conversion history metadata

Revision ID: 0002_presets_and_history
Revises: 0001_initial
Create Date: 2026-12-31 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_presets_and_history"
down_revision: Union[str, None] = "0001_initial"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_presets",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("tool_id", sa.String(length=64), nullable=False),
        sa.Column("config_json", sa.Text(), nullable=False),
        sa.Column("is_pinned", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_user_presets_user_id"), "user_presets", ["user_id"], unique=False)
    op.create_index(op.f("ix_user_presets_tool_id"), "user_presets", ["tool_id"], unique=False)

    with op.batch_alter_table("conversion_logs") as batch_op:
        batch_op.add_column(sa.Column("input_filename", sa.String(length=255), nullable=True))
        batch_op.add_column(sa.Column("output_format", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("duration_ms", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("error_message", sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("conversion_logs") as batch_op:
        batch_op.drop_column("error_message")
        batch_op.drop_column("duration_ms")
        batch_op.drop_column("output_format")
        batch_op.drop_column("input_filename")

    op.drop_index(op.f("ix_user_presets_tool_id"), table_name="user_presets")
    op.drop_index(op.f("ix_user_presets_user_id"), table_name="user_presets")
    op.drop_table("user_presets")
