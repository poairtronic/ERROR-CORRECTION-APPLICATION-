import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDualApprovalSchema1783590000000 implements MigrationInterface {
  name = 'AddDualApprovalSchema1783590000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. defect_reports."flowType" (VARCHAR(20) NOT NULL DEFAULT 'TYPE_1' + CHECK)
    await queryRunner.query(`
      ALTER TABLE "public"."defect_reports"
      ADD COLUMN IF NOT EXISTS "flowType" varchar(20) NOT NULL DEFAULT 'TYPE_1'
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'CHK_defect_reports_flowType'
            AND conrelid = '"public"."defect_reports"'::regclass
        ) THEN
          ALTER TABLE "public"."defect_reports"
          ADD CONSTRAINT "CHK_defect_reports_flowType"
          CHECK ("flowType" IN ('TYPE_1', 'TYPE_2'));
        END IF;
      END $$;
    `);

    // 2. Single-row app_settings table holding active_flow_type
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "public"."app_settings" (
        "id" integer NOT NULL DEFAULT 1,
        "active_flow_type" varchar(20) NOT NULL DEFAULT 'TYPE_1',
        "updated_by_id" uuid NULL,
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_app_settings" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_app_settings_single_row" CHECK ("id" = 1),
        CONSTRAINT "CHK_app_settings_active_flow_type"
          CHECK ("active_flow_type" IN ('TYPE_1', 'TYPE_2')),
        CONSTRAINT "FK_app_settings_updated_by"
          FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id")
          ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`
      INSERT INTO "public"."app_settings" ("id", "active_flow_type")
      VALUES (1, 'TYPE_1')
      ON CONFLICT ("id") DO NOTHING
    `);

    // 3. senior_approval table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "public"."senior_approval" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "report_id" uuid NOT NULL,
        "approver_id" uuid NULL,
        "approved" boolean NOT NULL,
        "loophole_note" text NULL,
        "decision_note" text NULL,
        "biased_flag" boolean NOT NULL DEFAULT false,
        "remarks" text NULL,
        "approved_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_senior_approval" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_senior_approval_report_id" UNIQUE ("report_id"),
        CONSTRAINT "FK_senior_approval_report"
          FOREIGN KEY ("report_id") REFERENCES "public"."defect_reports"("id")
          ON DELETE CASCADE,
        CONSTRAINT "FK_senior_approval_approver"
          FOREIGN KEY ("approver_id") REFERENCES "public"."users"("id")
          ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_senior_approval_approver_id"
      ON "public"."senior_approval" ("approver_id")
    `);
  }

  public async down(): Promise<void> {
    // Non-destructive policy: no DROP statements in Phase 1 migrations.
  }
}
