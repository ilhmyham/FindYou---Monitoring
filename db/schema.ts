import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", [
  "superuser",
  "admin",
  "koordinator",
  "petugas",
]);

export const stageEnum = pgEnum("stage", ["pratul", "tul"]);

export const fieldStatusEnum = pgEnum("field_status", [
  "janji_bayar",
  "sudah_bayar",
  "rumah_kosong",
  "menolak",
  "tidak_ditemukan",
  "padam",
  "copot_mcb",
  "bongkar",
]);

export const reviewStatusEnum = pgEnum("review_status", [
  "menunggu",
  "disahkan",
  "ditolak",
]);

export const requestStatusEnum = pgEnum("request_status", [
  "menunggu",
  "disetujui",
  "ditolak",
  "terpakai",
]);

export const anomalyTypeEnum = pgEnum("anomaly_type", [
  "tidak_absen",
  "absen_luar_radius",
  "lokasi_palsu",
  "lompatan_jarak",
  "bukti_jauh",
  "sinyal_hilang",
  "diam_lama",
]);

export const sessionChannelEnum = pgEnum("session_channel", ["web", "mobile"]);

export const paymentMatchStatusEnum = pgEnum("payment_match_status", [
  "cocok",
  "selisih",
  "tidak_ditemukan",
  "perlu_pilih_periode",
]);

export const offices = pgTable("offices", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  name: text("name").notNull(),
  latitude: doublePrecision("latitude").notNull(),
  longitude: doublePrecision("longitude").notNull(),
  radiusM: integer("radius_m").notNull().default(100),
});

export const users = pgTable(
  "users",
  {
    id: bigint("id", { mode: "number" })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    name: text("name").notNull(),
    username: text("username").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    role: userRoleEnum("role").notNull(),
    coordinatorId: bigint("coordinator_id", { mode: "number" }).references(
      (): AnyPgColumn => users.id
    ),
    officeId: bigint("office_id", { mode: "number" }).references(
      () => offices.id
    ),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    check(
      "users_petugas_coordinator_check",
      sql`(${table.role} = 'petugas') = (${table.coordinatorId} IS NOT NULL)`
    ),
    check(
      "users_petugas_office_check",
      sql`${table.role} <> 'petugas' OR ${table.officeId} IS NOT NULL`
    ),
    index("idx_users_role").on(table.role),
    index("idx_users_coordinator_id").on(table.coordinatorId),
  ]
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: bigint("user_id", { mode: "number" })
      .notNull()
      .references(() => users.id),
    tokenHash: text("token_hash").notNull().unique(),
    channel: sessionChannelEnum("channel").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_sessions_user_id").on(table.userId),
    index("idx_sessions_expires_at").on(table.expiresAt),
  ]
);

export const officerAliases = pgTable("officer_aliases", {
  alias: text("alias").primaryKey(),
  userId: bigint("user_id", { mode: "number" })
    .notNull()
    .references(() => users.id),
});

export const customers = pgTable(
  "customers",
  {
    id: bigint("id", { mode: "number" })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    idpel: varchar("idpel", { length: 12 }).notNull().unique(),
    name: text("name").notNull(),
    address: text("address"),
    gol: text("gol"),
    tarif: text("tarif"),
    daya: integer("daya"),
    noRbm: text("no_rbm"),
    gardu: text("gardu"),
    kodeBaca: text("kode_baca"),
    hariBaca: text("hari_baca"),
    sourceLat: doublePrecision("source_lat"),
    sourceLng: doublePrecision("source_lng"),
    taggedLat: doublePrecision("tagged_lat"),
    taggedLng: doublePrecision("tagged_lng"),
    taggedAt: timestamp("tagged_at", { withTimezone: true }),
    nikEncrypted: text("nik_encrypted"),
    phone1: text("phone_1"),
    phone2: text("phone_2"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [index("idx_kode_baca").on(table.kodeBaca)]
);

export const importBatches = pgTable("import_batches", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  fileName: text("file_name").notNull(),
  uploadedBy: bigint("uploaded_by", { mode: "number" })
    .notNull()
    .references(() => users.id),
  rowCount: integer("row_count").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const arrears = pgTable(
  "arrears",
  {
    id: bigint("id", { mode: "number" })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    batchId: bigint("batch_id", { mode: "number" })
      .notNull()
      .references(() => importBatches.id),
    customerId: bigint("customer_id", { mode: "number" })
      .notNull()
      .references(() => customers.id),
    officerId: bigint("officer_id", { mode: "number" })
      .notNull()
      .references(() => users.id),
    blAwal: char("bl_awal", { length: 6 }).notNull(),
    blAkhir: char("bl_akhir", { length: 6 }).notNull(),
    lbr: integer("lbr").notNull(),
    rptag: bigint("rptag", { mode: "number" }).notNull(),
    rpbk: bigint("rpbk", { mode: "number" }).notNull(),
    total: bigint("total", { mode: "number" }).notNull(),
    cluster2: text("cluster_2"),
    cluster3: text("cluster_3"),
    kategori: text("kategori"),
    stage: stageEnum("stage").notNull().default("pratul"),
    firstInputAt: timestamp("first_input_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    extra: jsonb("extra")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
  },
  (table) => [
    unique("arrears_customer_bl_akhir_unique").on(
      table.customerId,
      table.blAkhir
    ),
    check("arrears_lbr_positive", sql`${table.lbr} > 0`),
    index("idx_arrears_officer").on(table.officerId, table.blAkhir),
  ]
);

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey(),
    arrearsId: bigint("arrears_id", { mode: "number" })
      .notNull()
      .references(() => arrears.id),
    officerId: bigint("officer_id", { mode: "number" })
      .notNull()
      .references(() => users.id),
    stage: stageEnum("stage").notNull(),
    status: fieldStatusEnum("status").notNull(),
    submittedNikEncrypted: text("submitted_nik_encrypted"),
    submittedPhone1: text("submitted_phone_1"),
    submittedPhone2: text("submitted_phone_2"),
    note: text("note"),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    distanceM: real("distance_m"),
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    reviewStatus: reviewStatusEnum("review_status")
      .notNull()
      .default("menunggu"),
    reviewedBy: bigint("reviewed_by", { mode: "number" }).references(
      () => users.id
    ),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
  },
  (table) => [
    index("idx_reports_arrears_id").on(table.arrearsId),
    index("idx_reports_officer_id").on(table.officerId),
    index("idx_reports_review_status").on(table.reviewStatus),
  ]
);

export const reportPhotos = pgTable(
  "report_photos",
  {
    reportId: uuid("report_id")
      .notNull()
      .references(() => reports.id),
    slot: smallint("slot").notNull(),
    filePath: text("file_path").notNull(),
    sha256: text("sha256").notNull(),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.reportId, table.slot] }),
    check("report_photos_slot_check", sql`${table.slot} BETWEEN 1 AND 3`),
  ]
);

export const editRequests = pgTable(
  "edit_requests",
  {
    id: bigint("id", { mode: "number" })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => reports.id),
    requestedBy: bigint("requested_by", { mode: "number" })
      .notNull()
      .references(() => users.id),
    reason: text("reason").notNull(),
    status: requestStatusEnum("status").notNull().default("menunggu"),
    decidedBy: bigint("decided_by", { mode: "number" }).references(
      () => users.id
    ),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_edit_requests_report_status").on(table.reportId, table.status),
  ]
);

export const reportEdits = pgTable(
  "report_edits",
  {
    id: bigint("id", { mode: "number" })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => reports.id),
    editedBy: bigint("edited_by", { mode: "number" })
      .notNull()
      .references(() => users.id),
    requestId: bigint("request_id", { mode: "number" }).references(
      () => editRequests.id
    ),
    beforeData: jsonb("before_data")
      .$type<Record<string, unknown>>()
      .notNull(),
    editedAt: timestamp("edited_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_report_edits_report_edited_at").on(
      table.reportId,
      table.editedAt
    ),
  ]
);

export const attendances = pgTable(
  "attendances",
  {
    id: bigint("id", { mode: "number" })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    officerId: bigint("officer_id", { mode: "number" })
      .notNull()
      .references(() => users.id),
    workDate: date("work_date").notNull(),
    checkInAt: timestamp("check_in_at", { withTimezone: true }).notNull(),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    distanceM: real("distance_m").notNull(),
    photoPath: text("photo_path").notNull(),
    checkOutAt: timestamp("check_out_at", { withTimezone: true }),
  },
  (table) => [
    unique("attendances_officer_work_date_unique").on(
      table.officerId,
      table.workDate
    ),
  ]
);

export const locationPoints = pgTable(
  "location_points",
  {
    id: bigint("id", { mode: "number" })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    attendanceId: bigint("attendance_id", { mode: "number" })
      .notNull()
      .references(() => attendances.id),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    accuracyM: real("accuracy_m"),
    isMock: boolean("is_mock").notNull().default(false),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    unique("location_points_attendance_recorded_unique").on(
      table.attendanceId,
      table.recordedAt
    ),
  ]
);

export const anomalies = pgTable(
  "anomalies",
  {
    id: bigint("id", { mode: "number" })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    officerId: bigint("officer_id", { mode: "number" })
      .notNull()
      .references(() => users.id),
    type: anomalyTypeEnum("type").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    detail: jsonb("detail")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    handledBy: bigint("handled_by", { mode: "number" }).references(
      () => users.id
    ),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    note: text("note"),
  },
  (table) => [
    unique("anomalies_officer_type_started_unique").on(
      table.officerId,
      table.type,
      table.startedAt
    ),
  ]
);

export const payments = pgTable(
  "payments",
  {
    id: bigint("id", { mode: "number" })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    arrearsId: bigint("arrears_id", { mode: "number" }).references(
      () => arrears.id
    ),
    idpel: varchar("idpel", { length: 12 }),
    blAkhir: char("bl_akhir", { length: 6 }),
    externalRef: text("external_ref"),
    dedupeKey: text("dedupe_key").notNull().unique(),
    amount: bigint("amount", { mode: "number" }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
    sourceFile: text("source_file").notNull(),
    matchStatus: paymentMatchStatusEnum("match_status")
      .notNull()
      .default("cocok"),
    matchNote: text("match_note"),
    uploadedBy: bigint("uploaded_by", { mode: "number" }).references(
      () => users.id
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    approvedBy: bigint("approved_by", { mode: "number" }).references(
      () => users.id
    ),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_payments_arrears_id").on(table.arrearsId),
    index("idx_payments_approved_at").on(table.approvedAt),
    index("idx_payments_paid_at").on(table.paidAt),
    index("idx_payments_match_status").on(table.matchStatus),
  ]
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigint("id", { mode: "number" })
      .generatedAlwaysAsIdentity()
      .primaryKey(),
    actorId: bigint("actor_id", { mode: "number" })
      .notNull()
      .references(() => users.id),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    beforeData: jsonb("before_data").$type<Record<string, unknown> | null>(),
    afterData: jsonb("after_data").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "audit_logs_action_check",
      sql`${table.action} IN ('create', 'update', 'delete', 'read', 'unmask', 'export')`
    ),
    index("idx_audit_logs_created_at").on(table.createdAt),
    index("idx_audit_logs_actor_id").on(table.actorId),
    index("idx_audit_logs_entity").on(table.entity, table.entityId),
  ]
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
});

export type UserRole = (typeof userRoleEnum.enumValues)[number];
export type Stage = (typeof stageEnum.enumValues)[number];
export type FieldStatus = (typeof fieldStatusEnum.enumValues)[number];
export type ReviewStatus = (typeof reviewStatusEnum.enumValues)[number];
export type RequestStatus = (typeof requestStatusEnum.enumValues)[number];
export type AnomalyType = (typeof anomalyTypeEnum.enumValues)[number];
export type SessionChannel = (typeof sessionChannelEnum.enumValues)[number];
export type PaymentMatchStatus =
  (typeof paymentMatchStatusEnum.enumValues)[number];
