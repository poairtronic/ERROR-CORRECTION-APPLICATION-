import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAppSettingsAuditLog1783600000000 implements MigrationInterface {
  name = 'CreateAppSettingsAuditLog1783600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "public"."app_settings_audit_log" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "setting_key" varchar(64) NOT NULL,
        "old_value" varchar(64) NULL,
        "new_value" varchar(64) NOT NULL,
        "changed_by_id" uuid NULL,
        "changed_by_role" varchar(50) NOT NULL,
        "changed_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_app_settings_audit_log" PRIMARY KEY ("id"),
        CONSTRAINT "FK_app_settings_audit_log_user"
          FOREIGN KEY ("changed_by_id") REFERENCES "public"."users"("id")
          ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_app_settings_audit_log_changed_at"
      ON "public"."app_settings_audit_log" ("changed_at")
    `);
  }

  public async down(): Promise<void> {
    // Non-destructive policy: no DROP statements.
  }
}
