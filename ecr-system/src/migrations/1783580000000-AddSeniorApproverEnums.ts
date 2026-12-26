import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSeniorApproverEnums1783580000000 implements MigrationInterface {
  name = 'AddSeniorApproverEnums1783580000000';
  transaction = false;

  public async up(queryRunner: QueryRunner): Promise<void> {
    const roleEnumRows = await queryRunner.query(
      `SELECT 1 FROM pg_type t
       JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typname = 'users_role_enum'`,
    );
    if (Array.isArray(roleEnumRows) && roleEnumRows.length > 0) {
      await queryRunner.query(
        `ALTER TYPE "public"."users_role_enum" ADD VALUE IF NOT EXISTS 'SENIOR_APPROVER'`,
      );
    }

    const statusEnumRows = await queryRunner.query(
      `SELECT 1 FROM pg_type t
       JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typname = 'defect_reports_status_enum'`,
    );
    if (Array.isArray(statusEnumRows) && statusEnumRows.length > 0) {
      await queryRunner.query(
        `ALTER TYPE "public"."defect_reports_status_enum" ADD VALUE IF NOT EXISTS 'PENDING_SENIOR_APPROVAL'`,
      );
    }
  }

  public async down(): Promise<void> {
    // PostgreSQL does not safely support removing enum values in place.
    // Leaving unused additive enum values preserves old and new code compatibility.
  }
}
