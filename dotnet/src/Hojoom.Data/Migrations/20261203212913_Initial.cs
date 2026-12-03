using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Hojoom.Data.Migrations
{
    /// <inheritdoc />
    public partial class Initial : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "action_links",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    token_hash = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: false),
                    membership_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    ref_id = table.Column<string>(type: "text", nullable: false),
                    revision = table.Column<long>(type: "bigint", nullable: true),
                    step = table.Column<long>(type: "bigint", nullable: true),
                    expires_at = table.Column<string>(type: "text", nullable: false),
                    used_at = table.Column<string>(type: "text", nullable: true),
                    used_result = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_action_links", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "activation_reminders",
                columns: table => new
                {
                    company_id = table.Column<string>(type: "text", nullable: false),
                    stage = table.Column<string>(type: "text", nullable: false),
                    step = table.Column<string>(type: "text", nullable: false),
                    sent_at = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_activation_reminders", x => new { x.company_id, x.stage, x.step });
                });

            migrationBuilder.CreateTable(
                name: "activity_log",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    login_id = table.Column<string>(type: "text", nullable: true),
                    user_id = table.Column<string>(type: "text", nullable: true),
                    company_id = table.Column<string>(type: "text", nullable: true),
                    role = table.Column<string>(type: "text", nullable: true),
                    support_id = table.Column<string>(type: "text", nullable: true),
                    action = table.Column<string>(type: "text", nullable: false),
                    category = table.Column<string>(type: "text", nullable: true),
                    entity = table.Column<string>(type: "text", nullable: true),
                    @ref = table.Column<string>(name: "ref", type: "text", nullable: true),
                    summary = table.Column<string>(type: "text", nullable: true),
                    changes_json = table.Column<string>(type: "text", nullable: true),
                    items_json = table.Column<string>(type: "text", nullable: true),
                    items_count = table.Column<long>(type: "bigint", nullable: true),
                    method = table.Column<string>(type: "text", nullable: true),
                    path = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_activity_log", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "ai_usage",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    feature = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: true),
                    engine = table.Column<string>(type: "text", nullable: false),
                    ok = table.Column<long>(type: "bigint", nullable: false),
                    input_tokens = table.Column<long>(type: "bigint", nullable: true),
                    output_tokens = table.Column<long>(type: "bigint", nullable: true),
                    cost_usd = table.Column<double>(type: "double precision", nullable: false, defaultValue: 0.0),
                    ms = table.Column<long>(type: "bigint", nullable: true),
                    error = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ai_usage", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "audit_log",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    company_id = table.Column<string>(type: "text", nullable: true),
                    user_id = table.Column<string>(type: "text", nullable: true),
                    membership_role = table.Column<string>(type: "text", nullable: true),
                    action = table.Column<string>(type: "text", nullable: false),
                    entity = table.Column<string>(type: "text", nullable: true),
                    entity_id = table.Column<string>(type: "text", nullable: true),
                    data_json = table.Column<string>(type: "text", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    login_id = table.Column<string>(type: "text", nullable: true),
                    support_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_audit_log", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "authorization_attempts",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    uid = table.Column<string>(type: "text", nullable: true),
                    tag_id = table.Column<string>(type: "text", nullable: true),
                    asset_id = table.Column<string>(type: "text", nullable: true),
                    operator_user_id = table.Column<string>(type: "text", nullable: true),
                    result = table.Column<string>(type: "text", nullable: false),
                    reasons_json = table.Column<string>(type: "text", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_authorization_attempts", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "chat_messages",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    thread_id = table.Column<string>(type: "text", nullable: false),
                    sender = table.Column<string>(type: "text", nullable: false),
                    author_id = table.Column<string>(type: "text", nullable: true),
                    body = table.Column<string>(type: "text", nullable: true),
                    payload_json = table.Column<string>(type: "text", nullable: true),
                    intent = table.Column<string>(type: "text", nullable: true),
                    attachment_name = table.Column<string>(type: "text", nullable: true),
                    attachment_path = table.Column<string>(type: "text", nullable: true),
                    attachment_type = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_chat_messages", x => x.id);
                    table.CheckConstraint("ck_chat_messages_0", "sender IN ('user','bot','agent','system')");
                });

            migrationBuilder.CreateTable(
                name: "chat_threads",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: false),
                    membership_id = table.Column<string>(type: "text", nullable: true),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    context_type = table.Column<string>(type: "text", nullable: true),
                    context_id = table.Column<string>(type: "text", nullable: true),
                    context_label = table.Column<string>(type: "text", nullable: true),
                    ticket_id = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false),
                    updated_at = table.Column<string>(type: "text", nullable: false),
                    user_read_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_chat_threads", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "companies",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    type = table.Column<string>(type: "text", nullable: false),
                    name_ar = table.Column<string>(type: "text", nullable: false),
                    name_en = table.Column<string>(type: "text", nullable: true),
                    cr_number = table.Column<string>(type: "text", nullable: true),
                    vat_number = table.Column<string>(type: "text", nullable: true),
                    city = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    is_demo = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    settings_json = table.Column<string>(type: "text", nullable: false, defaultValue: "{}"),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    source_json = table.Column<string>(type: "text", nullable: true),
                    referral_code = table.Column<string>(type: "text", nullable: true),
                    referred_by = table.Column<string>(type: "text", nullable: true),
                    logo_file_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_companies", x => x.id);
                    table.CheckConstraint("ck_companies_0", "type IN ('client','carrier','supplier','platform')");
                    table.CheckConstraint("ck_companies_1", "status IN ('pending','approved','suspended','rejected')");
                });

            migrationBuilder.CreateTable(
                name: "counters",
                columns: table => new
                {
                    name = table.Column<string>(type: "text", nullable: false),
                    value = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_counters", x => x.name);
                });

            migrationBuilder.CreateTable(
                name: "cx_asset_moves",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    asset_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    from_holder_type = table.Column<string>(type: "text", nullable: true),
                    from_holder_id = table.Column<string>(type: "text", nullable: true),
                    to_holder_type = table.Column<string>(type: "text", nullable: true),
                    to_holder_id = table.Column<string>(type: "text", nullable: true),
                    handed_by = table.Column<string>(type: "text", nullable: true),
                    received_by = table.Column<string>(type: "text", nullable: true),
                    status_before = table.Column<string>(type: "text", nullable: true),
                    status_after = table.Column<string>(type: "text", nullable: true),
                    condition_before = table.Column<string>(type: "text", nullable: true),
                    condition_after = table.Column<string>(type: "text", nullable: true),
                    accessories = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true),
                    request_id = table.Column<string>(type: "text", nullable: true),
                    confirm_status = table.Column<string>(type: "text", nullable: true),
                    confirmed_at = table.Column<string>(type: "text", nullable: true),
                    dispute_note = table.Column<string>(type: "text", nullable: true),
                    review_result = table.Column<string>(type: "text", nullable: true),
                    by_user = table.Column<string>(type: "text", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_asset_moves", x => x.id);
                    table.CheckConstraint("ck_cx_asset_moves_0", "confirm_status IN ('pending','confirmed','disputed')");
                });

            migrationBuilder.CreateTable(
                name: "cx_assets",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    code = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    type = table.Column<string>(type: "text", nullable: false),
                    serial = table.Column<string>(type: "text", nullable: true),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    location = table.Column<string>(type: "text", nullable: true),
                    warehouse_id = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "available"),
                    holder_type = table.Column<string>(type: "text", nullable: true),
                    holder_id = table.Column<string>(type: "text", nullable: true),
                    condition = table.Column<string>(type: "text", nullable: true),
                    accessories = table.Column<string>(type: "text", nullable: true),
                    value_halalas = table.Column<long>(type: "bigint", nullable: true),
                    qr_token = table.Column<string>(type: "text", nullable: true),
                    due_back_on = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    import_batch = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_assets", x => x.id);
                    table.CheckConstraint("ck_cx_assets_0", "status IN ('available','assigned','maintenance','lost','damaged','review','retired')");
                    table.CheckConstraint("ck_cx_assets_1", "holder_type IN ('employee','project')");
                });

            migrationBuilder.CreateTable(
                name: "cx_contract_sends",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    contract_id = table.Column<string>(type: "text", nullable: false),
                    version_id = table.Column<string>(type: "text", nullable: false),
                    channel = table.Column<string>(type: "text", nullable: false),
                    recipient = table.Column<string>(type: "text", nullable: false),
                    token = table.Column<string>(type: "text", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "sent"),
                    sent_by = table.Column<string>(type: "text", nullable: true),
                    sent_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    opened_at = table.Column<string>(type: "text", nullable: true),
                    signed_at = table.Column<string>(type: "text", nullable: true),
                    signer_name = table.Column<string>(type: "text", nullable: true),
                    signer_title = table.Column<string>(type: "text", nullable: true),
                    ip = table.Column<string>(type: "text", nullable: true),
                    device = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_contract_sends", x => x.id);
                    table.CheckConstraint("ck_cx_contract_sends_0", "status IN ('sent','opened','signed','revoked')");
                });

            migrationBuilder.CreateTable(
                name: "cx_contract_versions",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    request_id = table.Column<string>(type: "text", nullable: true),
                    contract_id = table.Column<string>(type: "text", nullable: true),
                    version = table.Column<long>(type: "bigint", nullable: false),
                    file_id = table.Column<string>(type: "text", nullable: false),
                    sha256 = table.Column<string>(type: "text", nullable: false),
                    note = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_contract_versions", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "cx_contracts",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    title = table.Column<string>(type: "text", nullable: false),
                    supplier = table.Column<string>(type: "text", nullable: false),
                    supplier_email = table.Column<string>(type: "text", nullable: true),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    scope = table.Column<string>(type: "text", nullable: true),
                    value_halalas = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    start_date = table.Column<string>(type: "text", nullable: false),
                    end_date = table.Column<string>(type: "text", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false),
                    parent_contract_id = table.Column<string>(type: "text", nullable: true),
                    request_id = table.Column<string>(type: "text", nullable: true),
                    approved_version_id = table.Column<string>(type: "text", nullable: true),
                    signed_at = table.Column<string>(type: "text", nullable: true),
                    signer_name = table.Column<string>(type: "text", nullable: true),
                    sign_proof_json = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_contracts", x => x.id);
                    table.CheckConstraint("ck_cx_contracts_0", "status IN ('approved','sent','signed','active','expired','terminated','renewed')");
                });

            migrationBuilder.CreateTable(
                name: "cx_decisions",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    request_id = table.Column<string>(type: "text", nullable: false),
                    step = table.Column<long>(type: "bigint", nullable: false),
                    revision = table.Column<long>(type: "bigint", nullable: false),
                    step_label = table.Column<string>(type: "text", nullable: true),
                    decision = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: false),
                    membership_id = table.Column<string>(type: "text", nullable: true),
                    on_behalf_membership_id = table.Column<string>(type: "text", nullable: true),
                    comment = table.Column<string>(type: "text", nullable: true),
                    version_id = table.Column<string>(type: "text", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_decisions", x => x.id);
                    table.CheckConstraint("ck_cx_decisions_0", "decision IN ('approve','reject','return','comment')");
                });

            migrationBuilder.CreateTable(
                name: "cx_delegations",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    from_membership_id = table.Column<string>(type: "text", nullable: false),
                    to_membership_id = table.Column<string>(type: "text", nullable: false),
                    starts_on = table.Column<string>(type: "text", nullable: false),
                    ends_on = table.Column<string>(type: "text", nullable: false),
                    reason = table.Column<string>(type: "text", nullable: true),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_delegations", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "cx_events",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    request_id = table.Column<string>(type: "text", nullable: true),
                    contract_id = table.Column<string>(type: "text", nullable: true),
                    action = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: true),
                    data_json = table.Column<string>(type: "text", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_events", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "cx_files",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    owner_type = table.Column<string>(type: "text", nullable: false),
                    owner_id = table.Column<string>(type: "text", nullable: false),
                    file_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false, defaultValue: "photo"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_files", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "cx_flows",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    req_type = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    min_amount_halalas = table.Column<long>(type: "bigint", nullable: true),
                    max_amount_halalas = table.Column<long>(type: "bigint", nullable: true),
                    steps_json = table.Column<string>(type: "text", nullable: false),
                    priority = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_flows", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "cx_grants",
                columns: table => new
                {
                    membership_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    perms_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    warehouse_ids_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    updated_by = table.Column<string>(type: "text", nullable: true),
                    updated_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_grants", x => x.membership_id);
                });

            migrationBuilder.CreateTable(
                name: "cx_items",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    code = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    unit = table.Column<string>(type: "text", nullable: false, defaultValue: "حبة"),
                    category = table.Column<string>(type: "text", nullable: false, defaultValue: "part"),
                    tracking = table.Column<string>(type: "text", nullable: false, defaultValue: "qty"),
                    min_qty = table.Column<double>(type: "double precision", nullable: false, defaultValue: 0.0),
                    unit_cost_halalas = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    qr_token = table.Column<string>(type: "text", nullable: true),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_items", x => x.id);
                    table.CheckConstraint("ck_cx_items_0", "tracking IN ('qty','serial')");
                });

            migrationBuilder.CreateTable(
                name: "cx_moves",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    item_id = table.Column<string>(type: "text", nullable: false),
                    serial_id = table.Column<string>(type: "text", nullable: true),
                    from_warehouse_id = table.Column<string>(type: "text", nullable: true),
                    to_warehouse_id = table.Column<string>(type: "text", nullable: true),
                    qty = table.Column<double>(type: "double precision", nullable: false),
                    before_qty = table.Column<double>(type: "double precision", nullable: true),
                    after_qty = table.Column<double>(type: "double precision", nullable: true),
                    unit_cost_halalas = table.Column<long>(type: "bigint", nullable: true),
                    total_cost_halalas = table.Column<long>(type: "bigint", nullable: true),
                    target_type = table.Column<string>(type: "text", nullable: true),
                    target_id = table.Column<string>(type: "text", nullable: true),
                    work_order_id = table.Column<string>(type: "text", nullable: true),
                    request_id = table.Column<string>(type: "text", nullable: true),
                    request_line_id = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true),
                    op_key = table.Column<string>(type: "text", nullable: true),
                    by_user = table.Column<string>(type: "text", nullable: true),
                    received_by = table.Column<string>(type: "text", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_moves", x => x.id);
                    table.CheckConstraint("ck_cx_moves_0", "kind IN ('receive','issue','transfer','return','count')");
                });

            migrationBuilder.CreateTable(
                name: "cx_people",
                columns: table => new
                {
                    membership_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    manager_membership_id = table.Column<string>(type: "text", nullable: true),
                    employee_no = table.Column<string>(type: "text", nullable: true),
                    department = table.Column<string>(type: "text", nullable: true),
                    job_title = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "active")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_people", x => x.membership_id);
                });

            migrationBuilder.CreateTable(
                name: "cx_request_lines",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    request_id = table.Column<string>(type: "text", nullable: false),
                    item_id = table.Column<string>(type: "text", nullable: true),
                    description = table.Column<string>(type: "text", nullable: false),
                    qty = table.Column<double>(type: "double precision", nullable: false),
                    qty_done = table.Column<double>(type: "double precision", nullable: false, defaultValue: 0.0),
                    unit_cost_halalas = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_request_lines", x => x.id);
                    table.CheckConstraint("ck_cx_request_lines_0", "qty > 0");
                });

            migrationBuilder.CreateTable(
                name: "cx_requests",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    type = table.Column<string>(type: "text", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false),
                    requester_membership_id = table.Column<string>(type: "text", nullable: false),
                    requester_user_id = table.Column<string>(type: "text", nullable: false),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    asset_id = table.Column<string>(type: "text", nullable: true),
                    target_type = table.Column<string>(type: "text", nullable: true),
                    target_id = table.Column<string>(type: "text", nullable: true),
                    work_order_id = table.Column<string>(type: "text", nullable: true),
                    warehouse_id = table.Column<string>(type: "text", nullable: true),
                    to_warehouse_id = table.Column<string>(type: "text", nullable: true),
                    to_membership_id = table.Column<string>(type: "text", nullable: true),
                    contract_id = table.Column<string>(type: "text", nullable: true),
                    title = table.Column<string>(type: "text", nullable: false),
                    reason = table.Column<string>(type: "text", nullable: true),
                    amount_halalas = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    supplier = table.Column<string>(type: "text", nullable: true),
                    data_json = table.Column<string>(type: "text", nullable: false, defaultValue: "{}"),
                    flow_id = table.Column<string>(type: "text", nullable: true),
                    steps_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    step = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    revision = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    step_since = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    updated_at = table.Column<string>(type: "text", nullable: true),
                    approved_at = table.Column<string>(type: "text", nullable: true),
                    fulfilled_at = table.Column<string>(type: "text", nullable: true),
                    completed_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_requests", x => x.id);
                    table.CheckConstraint("ck_cx_requests_0", "status IN ('pending','returned','rejected','approved','partially_fulfilled','fulfilled','completed','cancelled')");
                });

            migrationBuilder.CreateTable(
                name: "cx_serials",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    item_id = table.Column<string>(type: "text", nullable: false),
                    serial = table.Column<string>(type: "text", nullable: false),
                    warehouse_id = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "in_stock"),
                    target_type = table.Column<string>(type: "text", nullable: true),
                    target_id = table.Column<string>(type: "text", nullable: true),
                    work_order_id = table.Column<string>(type: "text", nullable: true),
                    qr_token = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_serials", x => x.id);
                    table.CheckConstraint("ck_cx_serials_0", "status IN ('in_stock','issued','installed','returned','scrapped')");
                });

            migrationBuilder.CreateTable(
                name: "cx_settings",
                columns: table => new
                {
                    company_id = table.Column<string>(type: "text", nullable: false),
                    settings_json = table.Column<string>(type: "text", nullable: false, defaultValue: "{}")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_settings", x => x.company_id);
                });

            migrationBuilder.CreateTable(
                name: "cx_stock",
                columns: table => new
                {
                    warehouse_id = table.Column<string>(type: "text", nullable: false),
                    item_id = table.Column<string>(type: "text", nullable: false),
                    qty = table.Column<double>(type: "double precision", nullable: false, defaultValue: 0.0),
                    bin = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_stock", x => new { x.warehouse_id, x.item_id });
                    table.CheckConstraint("ck_cx_stock_0", "qty >= 0");
                });

            migrationBuilder.CreateTable(
                name: "cx_warehouses",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    code = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    keeper_membership_id = table.Column<string>(type: "text", nullable: true),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cx_warehouses", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "exceptions",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    type = table.Column<string>(type: "text", nullable: false),
                    ref_type = table.Column<string>(type: "text", nullable: false),
                    ref_id = table.Column<string>(type: "text", nullable: false),
                    title = table.Column<string>(type: "text", nullable: false),
                    details_json = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "open"),
                    decided_by = table.Column<string>(type: "text", nullable: true),
                    decided_at = table.Column<string>(type: "text", nullable: true),
                    decision_reason = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_exceptions", x => x.id);
                    table.CheckConstraint("ck_exceptions_0", "status IN ('open','approved','rejected')");
                });

            migrationBuilder.CreateTable(
                name: "geofence_visits",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    geofence_id = table.Column<string>(type: "text", nullable: false),
                    target_type = table.Column<string>(type: "text", nullable: false),
                    target_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: true),
                    device_id = table.Column<string>(type: "text", nullable: true),
                    entered_at = table.Column<string>(type: "text", nullable: false),
                    exited_at = table.Column<string>(type: "text", nullable: true),
                    trip_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_geofence_visits", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "geofences",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: true),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    name = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    ref_type = table.Column<string>(type: "text", nullable: true),
                    ref_id = table.Column<string>(type: "text", nullable: true),
                    lat = table.Column<double>(type: "double precision", nullable: false),
                    lng = table.Column<double>(type: "double precision", nullable: false),
                    radius_m = table.Column<long>(type: "bigint", nullable: false),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_geofences", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "help_articles",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    title = table.Column<string>(type: "text", nullable: false),
                    body = table.Column<string>(type: "text", nullable: false),
                    keywords = table.Column<string>(type: "text", nullable: false),
                    audience = table.Column<string>(type: "text", nullable: false, defaultValue: "all"),
                    link = table.Column<string>(type: "text", nullable: true),
                    link_label = table.Column<string>(type: "text", nullable: true),
                    approved = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_help_articles", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "idempotency_keys",
                columns: table => new
                {
                    company_id = table.Column<string>(type: "text", nullable: false),
                    key = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    operation = table.Column<string>(type: "text", nullable: false),
                    request_hash = table.Column<string>(type: "text", nullable: false),
                    response_json = table.Column<string>(type: "text", nullable: false),
                    status_code = table.Column<int>(type: "integer", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_idempotency_keys", x => new { x.company_id, x.key });
                });

            migrationBuilder.CreateTable(
                name: "import_jobs",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: true),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: true),
                    kind = table.Column<string>(type: "text", nullable: false),
                    filename = table.Column<string>(type: "text", nullable: true),
                    total = table.Column<long>(type: "bigint", nullable: true),
                    ok = table.Column<long>(type: "bigint", nullable: true),
                    duplicate = table.Column<long>(type: "bigint", nullable: true),
                    errors = table.Column<long>(type: "bigint", nullable: true),
                    errors_json = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "checked"),
                    created_at = table.Column<string>(type: "text", nullable: false),
                    committed_at = table.Column<string>(type: "text", nullable: true),
                    committed_count = table.Column<long>(type: "bigint", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_import_jobs", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "integrations",
                columns: table => new
                {
                    key = table.Column<string>(type: "text", nullable: false),
                    config_enc = table.Column<string>(type: "text", nullable: true),
                    enabled = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    updated_by = table.Column<string>(type: "text", nullable: true),
                    updated_at = table.Column<string>(type: "text", nullable: true),
                    last_test_at = table.Column<string>(type: "text", nullable: true),
                    last_test_ok = table.Column<long>(type: "bigint", nullable: true),
                    last_test_msg = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_integrations", x => x.key);
                });

            migrationBuilder.CreateTable(
                name: "job_runs",
                columns: table => new
                {
                    name = table.Column<string>(type: "text", nullable: false),
                    label = table.Column<string>(type: "text", nullable: true),
                    interval_s = table.Column<long>(type: "bigint", nullable: true),
                    last_start = table.Column<string>(type: "text", nullable: true),
                    last_end = table.Column<string>(type: "text", nullable: true),
                    last_ok = table.Column<string>(type: "text", nullable: true),
                    last_error = table.Column<string>(type: "text", nullable: true),
                    last_error_at = table.Column<string>(type: "text", nullable: true),
                    runs = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    failures = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    last_ms = table.Column<long>(type: "bigint", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_job_runs", x => x.name);
                });

            migrationBuilder.CreateTable(
                name: "loading_points",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    code = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    city = table.Column<string>(type: "text", nullable: false),
                    lat = table.Column<double>(type: "double precision", nullable: true),
                    lng = table.Column<double>(type: "double precision", nullable: true),
                    products = table.Column<string>(type: "text", nullable: true),
                    kind = table.Column<string>(type: "text", nullable: true),
                    hours = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_loading_points", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "login_attempts",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    email = table.Column<string>(type: "text", nullable: true),
                    user_id = table.Column<string>(type: "text", nullable: true),
                    company_id = table.Column<string>(type: "text", nullable: true),
                    method = table.Column<string>(type: "text", nullable: true),
                    result = table.Column<string>(type: "text", nullable: false),
                    reason = table.Column<string>(type: "text", nullable: true),
                    ip = table.Column<string>(type: "text", nullable: true),
                    device = table.Column<string>(type: "text", nullable: true),
                    os = table.Column<string>(type: "text", nullable: true),
                    browser = table.Column<string>(type: "text", nullable: true),
                    login_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_login_attempts", x => x.id);
                    table.CheckConstraint("ck_login_attempts_0", "result IN ('success','failed')");
                });

            migrationBuilder.CreateTable(
                name: "login_challenges",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: false),
                    membership_id = table.Column<string>(type: "text", nullable: false),
                    attempts = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    expires_at = table.Column<string>(type: "text", nullable: false),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_login_challenges", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "login_sessions",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: false),
                    membership_id = table.Column<string>(type: "text", nullable: true),
                    company_id = table.Column<string>(type: "text", nullable: true),
                    role = table.Column<string>(type: "text", nullable: true),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    kind = table.Column<string>(type: "text", nullable: false, defaultValue: "password"),
                    support_id = table.Column<string>(type: "text", nullable: true),
                    ip = table.Column<string>(type: "text", nullable: true),
                    user_agent = table.Column<string>(type: "text", nullable: true),
                    device = table.Column<string>(type: "text", nullable: true),
                    os = table.Column<string>(type: "text", nullable: true),
                    browser = table.Column<string>(type: "text", nullable: true),
                    started_at = table.Column<string>(type: "text", nullable: false),
                    last_seen_at = table.Column<string>(type: "text", nullable: false),
                    expires_at = table.Column<string>(type: "text", nullable: false),
                    ended_at = table.Column<string>(type: "text", nullable: true),
                    end_reason = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_login_sessions", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "messages",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: true),
                    user_id = table.Column<string>(type: "text", nullable: true),
                    channel = table.Column<string>(type: "text", nullable: false),
                    to_addr = table.Column<string>(type: "text", nullable: false),
                    subject = table.Column<string>(type: "text", nullable: true),
                    body = table.Column<string>(type: "text", nullable: false),
                    link = table.Column<string>(type: "text", nullable: true),
                    category = table.Column<string>(type: "text", nullable: true),
                    action_link_id = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "queued"),
                    provider_id = table.Column<string>(type: "text", nullable: true),
                    error = table.Column<string>(type: "text", nullable: true),
                    attempts = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    cost_usd = table.Column<double>(type: "double precision", nullable: false, defaultValue: 0.0),
                    not_before = table.Column<string>(type: "text", nullable: true),
                    source_key = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    sent_at = table.Column<string>(type: "text", nullable: true),
                    updated_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_messages", x => x.id);
                    table.CheckConstraint("ck_messages_0", "channel IN ('whatsapp','email')");
                    table.CheckConstraint("ck_messages_1", "status IN ('queued','sent','delivered','read','failed','simulated')");
                });

            migrationBuilder.CreateTable(
                name: "notifications",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    role = table.Column<string>(type: "text", nullable: true),
                    title = table.Column<string>(type: "text", nullable: false),
                    body = table.Column<string>(type: "text", nullable: true),
                    link = table.Column<string>(type: "text", nullable: true),
                    source_key = table.Column<string>(type: "text", nullable: true),
                    read = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    user_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_notifications", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "notify_prefs",
                columns: table => new
                {
                    user_id = table.Column<string>(type: "text", nullable: false),
                    email = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    whatsapp = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    whatsapp_phone = table.Column<string>(type: "text", nullable: true),
                    categories_json = table.Column<string>(type: "text", nullable: false, defaultValue: "{}"),
                    quiet = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    updated_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_notify_prefs", x => x.user_id);
                });

            migrationBuilder.CreateTable(
                name: "ops_files",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    owner_type = table.Column<string>(type: "text", nullable: true),
                    owner_id = table.Column<string>(type: "text", nullable: true),
                    file_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    @private = table.Column<long>(name: "private", type: "bigint", nullable: false, defaultValue: 0L),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ops_files", x => x.id);
                    table.CheckConstraint("ck_ops_files_0", "owner_type IN ('hold','request','handover')");
                });

            migrationBuilder.CreateTable(
                name: "ops_grants",
                columns: table => new
                {
                    membership_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    perms_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    branch_ids_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    targets_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    updated_by = table.Column<string>(type: "text", nullable: true),
                    updated_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ops_grants", x => x.membership_id);
                });

            migrationBuilder.CreateTable(
                name: "ops_handovers",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    target_type = table.Column<string>(type: "text", nullable: false),
                    target_id = table.Column<string>(type: "text", nullable: false),
                    direction = table.Column<string>(type: "text", nullable: false),
                    place = table.Column<string>(type: "text", nullable: true),
                    from_party = table.Column<string>(type: "text", nullable: false),
                    to_party = table.Column<string>(type: "text", nullable: false),
                    condition = table.Column<string>(type: "text", nullable: true),
                    meter_value = table.Column<double>(type: "double precision", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false),
                    lat = table.Column<double>(type: "double precision", nullable: true),
                    lng = table.Column<double>(type: "double precision", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true),
                    hold_id = table.Column<string>(type: "text", nullable: true),
                    request_id = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ops_handovers", x => x.id);
                    table.CheckConstraint("ck_ops_handovers_0", "direction IN ('in','out')");
                });

            migrationBuilder.CreateTable(
                name: "ops_holds",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    target_type = table.Column<string>(type: "text", nullable: false),
                    target_id = table.Column<string>(type: "text", nullable: false),
                    reason_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    reason_name = table.Column<string>(type: "text", nullable: false),
                    blocks_assign = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    blocks_fueling = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    starts_at = table.Column<string>(type: "text", nullable: false),
                    expected_end = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false),
                    details_json = table.Column<string>(type: "text", nullable: false, defaultValue: "{}"),
                    @private = table.Column<long>(name: "private", type: "bigint", nullable: false, defaultValue: 0L),
                    affected_json = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    closed_at = table.Column<string>(type: "text", nullable: true),
                    closed_by = table.Column<string>(type: "text", nullable: true),
                    close_request_id = table.Column<string>(type: "text", nullable: true),
                    cancel_reason = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ops_holds", x => x.id);
                    table.CheckConstraint("ck_ops_holds_0", "target_type IN ('asset','vehicle','driver')");
                    table.CheckConstraint("ck_ops_holds_1", "status IN ('scheduled','open','closed','cancelled')");
                });

            migrationBuilder.CreateTable(
                name: "ops_reasons",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    target = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    blocks_fueling = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    approver = table.Column<string>(type: "text", nullable: false, defaultValue: "ops"),
                    required_docs_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    sort = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ops_reasons", x => x.id);
                    table.CheckConstraint("ck_ops_reasons_0", "target IN ('equipment','driver')");
                    table.CheckConstraint("ck_ops_reasons_1", "kind IN ('workshop','warehouse','accident','other','leave','hr_other')");
                    table.CheckConstraint("ck_ops_reasons_2", "approver IN ('ops','hr','admin')");
                });

            migrationBuilder.CreateTable(
                name: "ops_requests",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    target_type = table.Column<string>(type: "text", nullable: false),
                    target_id = table.Column<string>(type: "text", nullable: false),
                    hold_id = table.Column<string>(type: "text", nullable: false),
                    approver = table.Column<string>(type: "text", nullable: false),
                    note = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    requested_by = table.Column<string>(type: "text", nullable: false),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    decided_by = table.Column<string>(type: "text", nullable: true),
                    decided_at = table.Column<string>(type: "text", nullable: true),
                    decision_note = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ops_requests", x => x.id);
                    table.CheckConstraint("ck_ops_requests_0", "status IN ('pending','approved','rejected','cancelled')");
                });

            migrationBuilder.CreateTable(
                name: "ops_settings",
                columns: table => new
                {
                    company_id = table.Column<string>(type: "text", nullable: false),
                    settings_json = table.Column<string>(type: "text", nullable: false, defaultValue: "{}"),
                    updated_by = table.Column<string>(type: "text", nullable: true),
                    updated_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ops_settings", x => x.company_id);
                });

            migrationBuilder.CreateTable(
                name: "phone_consents",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    employee_type = table.Column<string>(type: "text", nullable: false),
                    employee_id = table.Column<string>(type: "text", nullable: false),
                    employee_name = table.Column<string>(type: "text", nullable: false),
                    phone = table.Column<string>(type: "text", nullable: false),
                    token = table.Column<string>(type: "text", nullable: false),
                    text_version = table.Column<string>(type: "text", nullable: false),
                    text_hash = table.Column<string>(type: "text", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    requested_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    accepted_at = table.Column<string>(type: "text", nullable: true),
                    ip = table.Column<string>(type: "text", nullable: true),
                    device = table.Column<string>(type: "text", nullable: true),
                    revoked_at = table.Column<string>(type: "text", nullable: true),
                    revoked_by = table.Column<string>(type: "text", nullable: true),
                    revoke_reason = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_phone_consents", x => x.id);
                    table.CheckConstraint("ck_phone_consents_0", "employee_type IN ('member','driver')");
                    table.CheckConstraint("ck_phone_consents_1", "status IN ('pending','accepted','revoked','expired')");
                });

            migrationBuilder.CreateTable(
                name: "platform_bank_accounts",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    bank_name = table.Column<string>(type: "text", nullable: false),
                    beneficiary = table.Column<string>(type: "text", nullable: false),
                    iban = table.Column<string>(type: "text", nullable: false),
                    account_no = table.Column<string>(type: "text", nullable: true),
                    swift = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    sort = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    updated_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_platform_bank_accounts", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "platform_flags",
                columns: table => new
                {
                    key = table.Column<string>(type: "text", nullable: false),
                    value_json = table.Column<string>(type: "text", nullable: false),
                    updated_by = table.Column<string>(type: "text", nullable: true),
                    updated_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_platform_flags", x => x.key);
                });

            migrationBuilder.CreateTable(
                name: "promo_codes",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    code = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    value = table.Column<long>(type: "bigint", nullable: false),
                    max_uses = table.Column<long>(type: "bigint", nullable: true),
                    first_order_only = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    expires_on = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true),
                    marketer = table.Column<string>(type: "text", nullable: true),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_promo_codes", x => x.id);
                    table.CheckConstraint("ck_promo_codes_0", "kind IN ('percent','fixed')");
                });

            migrationBuilder.CreateTable(
                name: "promo_redemptions",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    promo_id = table.Column<string>(type: "text", nullable: true),
                    referral_id = table.Column<string>(type: "text", nullable: true),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    order_id = table.Column<string>(type: "text", nullable: false),
                    invoice_id = table.Column<string>(type: "text", nullable: true),
                    discount_halalas = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "reserved"),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_promo_redemptions", x => x.id);
                    table.CheckConstraint("ck_promo_redemptions_0", "status IN ('reserved','applied','cancelled')");
                });

            migrationBuilder.CreateTable(
                name: "queue_claims",
                columns: table => new
                {
                    kind = table.Column<string>(type: "text", nullable: false),
                    ref_id = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: false),
                    claimed_at = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_queue_claims", x => new { x.kind, x.ref_id });
                });

            migrationBuilder.CreateTable(
                name: "referral_uses",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    invoice_id = table.Column<string>(type: "text", nullable: false),
                    pct = table.Column<long>(type: "bigint", nullable: false),
                    discount_halalas = table.Column<long>(type: "bigint", nullable: false),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_referral_uses", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "referral_visits",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    code = table.Column<string>(type: "text", nullable: false),
                    visitor = table.Column<string>(type: "text", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_referral_visits", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "referrals",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    referrer_company_id = table.Column<string>(type: "text", nullable: false),
                    invitee_company_id = table.Column<string>(type: "text", nullable: false),
                    code = table.Column<string>(type: "text", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "registered"),
                    reward_halalas = table.Column<long>(type: "bigint", nullable: true),
                    reward_pct = table.Column<long>(type: "bigint", nullable: true),
                    qualified_at = table.Column<string>(type: "text", nullable: true),
                    reward_due_at = table.Column<string>(type: "text", nullable: true),
                    rewarded_at = table.Column<string>(type: "text", nullable: true),
                    cancel_reason = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_referrals", x => x.id);
                    table.CheckConstraint("ck_referrals_0", "status IN ('registered','qualified','rewarded','cancelled')");
                });

            migrationBuilder.CreateTable(
                name: "server_errors",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    method = table.Column<string>(type: "text", nullable: true),
                    path = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<long>(type: "bigint", nullable: true),
                    message = table.Column<string>(type: "text", nullable: true),
                    stack = table.Column<string>(type: "text", nullable: true),
                    user_id = table.Column<string>(type: "text", nullable: true),
                    company_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_server_errors", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "support_access",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: true),
                    branch_ids_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    project_ids_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    perms_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    template = table.Column<string>(type: "text", nullable: true),
                    kind = table.Column<string>(type: "text", nullable: false, defaultValue: "permanent"),
                    expires_at = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "active"),
                    note = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false),
                    updated_by = table.Column<string>(type: "text", nullable: true),
                    updated_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_support_access", x => x.id);
                    table.CheckConstraint("ck_support_access_0", "kind IN ('temporary','permanent')");
                    table.CheckConstraint("ck_support_access_1", "status IN ('active','suspended','revoked')");
                });

            migrationBuilder.CreateTable(
                name: "support_events",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    support_id = table.Column<string>(type: "text", nullable: false),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    method = table.Column<string>(type: "text", nullable: true),
                    path = table.Column<string>(type: "text", nullable: true),
                    result = table.Column<string>(type: "text", nullable: false),
                    label = table.Column<string>(type: "text", nullable: true),
                    detail = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_support_events", x => x.id);
                    table.CheckConstraint("ck_support_events_0", "result IN ('allowed','denied','export')");
                });

            migrationBuilder.CreateTable(
                name: "support_sessions",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    admin_user_id = table.Column<string>(type: "text", nullable: false),
                    admin_membership_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    reason = table.Column<string>(type: "text", nullable: false),
                    grants_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    can_export = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    started_at = table.Column<string>(type: "text", nullable: false),
                    expires_at = table.Column<string>(type: "text", nullable: false),
                    ended_at = table.Column<string>(type: "text", nullable: true),
                    end_reason = table.Column<string>(type: "text", nullable: true),
                    ip = table.Column<string>(type: "text", nullable: true),
                    access_id = table.Column<string>(type: "text", nullable: true),
                    perms_json = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_support_sessions", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "support_tickets",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    thread_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    user_id = table.Column<string>(type: "text", nullable: false),
                    category = table.Column<string>(type: "text", nullable: false),
                    priority = table.Column<string>(type: "text", nullable: false, defaultValue: "normal"),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "new"),
                    subject = table.Column<string>(type: "text", nullable: false),
                    summary = table.Column<string>(type: "text", nullable: true),
                    ref_type = table.Column<string>(type: "text", nullable: true),
                    ref_id = table.Column<string>(type: "text", nullable: true),
                    ref_label = table.Column<string>(type: "text", nullable: true),
                    live = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    assigned_to = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false),
                    updated_at = table.Column<string>(type: "text", nullable: false),
                    first_response_at = table.Column<string>(type: "text", nullable: true),
                    resolved_at = table.Column<string>(type: "text", nullable: true),
                    due_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_support_tickets", x => x.id);
                    table.CheckConstraint("ck_support_tickets_0", "priority IN ('low','normal','high','urgent')");
                    table.CheckConstraint("ck_support_tickets_1", "status IN ('new','in_progress','waiting_customer','closed')");
                });

            migrationBuilder.CreateTable(
                name: "ticket_ai",
                columns: table => new
                {
                    ticket_id = table.Column<string>(type: "text", nullable: false),
                    summary = table.Column<string>(type: "text", nullable: true),
                    suggested_reply = table.Column<string>(type: "text", nullable: true),
                    priority = table.Column<string>(type: "text", nullable: true),
                    reasons = table.Column<string>(type: "text", nullable: true),
                    engine = table.Column<string>(type: "text", nullable: true),
                    updated_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_ticket_ai", x => x.ticket_id);
                });

            migrationBuilder.CreateTable(
                name: "tracking_alert_rules",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    scope_type = table.Column<string>(type: "text", nullable: false, defaultValue: "company"),
                    scope_id = table.Column<string>(type: "text", nullable: true),
                    type = table.Column<string>(type: "text", nullable: false),
                    params_json = table.Column<string>(type: "text", nullable: false, defaultValue: "{}"),
                    cooldown_min = table.Column<long>(type: "bigint", nullable: false, defaultValue: 30L),
                    notify_roles = table.Column<string>(type: "text", nullable: false, defaultValue: "client_admin"),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    created_by = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_tracking_alert_rules", x => x.id);
                    table.CheckConstraint("ck_tracking_alert_rules_0", "scope_type IN ('company','branch','asset')");
                    table.CheckConstraint("ck_tracking_alert_rules_1", "type IN ('geofence_enter','geofence_exit','stale','after_hours','speeding')");
                });

            migrationBuilder.CreateTable(
                name: "tracking_alerts",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    rule_id = table.Column<string>(type: "text", nullable: true),
                    type = table.Column<string>(type: "text", nullable: false),
                    target_type = table.Column<string>(type: "text", nullable: true),
                    target_id = table.Column<string>(type: "text", nullable: true),
                    device_id = table.Column<string>(type: "text", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false),
                    message = table.Column<string>(type: "text", nullable: false),
                    lat = table.Column<double>(type: "double precision", nullable: true),
                    lng = table.Column<double>(type: "double precision", nullable: true),
                    geofence_id = table.Column<string>(type: "text", nullable: true),
                    ack_by = table.Column<string>(type: "text", nullable: true),
                    ack_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_tracking_alerts", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "tracking_devices",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    provider = table.Column<string>(type: "text", nullable: false),
                    model = table.Column<string>(type: "text", nullable: true),
                    serial = table.Column<string>(type: "text", nullable: false),
                    label = table.Column<string>(type: "text", nullable: true),
                    company_id = table.Column<string>(type: "text", nullable: true),
                    installed_at = table.Column<string>(type: "text", nullable: true),
                    stale_after_min = table.Column<long>(type: "bigint", nullable: false, defaultValue: 15L),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "active"),
                    last_contact_at = table.Column<string>(type: "text", nullable: true),
                    last_fix_at = table.Column<string>(type: "text", nullable: true),
                    last_lat = table.Column<double>(type: "double precision", nullable: true),
                    last_lng = table.Column<double>(type: "double precision", nullable: true),
                    last_speed = table.Column<double>(type: "double precision", nullable: true),
                    last_heading = table.Column<double>(type: "double precision", nullable: true),
                    last_accuracy = table.Column<double>(type: "double precision", nullable: true),
                    last_extra_json = table.Column<string>(type: "text", nullable: true),
                    sim_json = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_tracking_devices", x => x.id);
                    table.CheckConstraint("ck_tracking_devices_0", "status IN ('active','retired')");
                });

            migrationBuilder.CreateTable(
                name: "tracking_links",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    device_id = table.Column<string>(type: "text", nullable: false),
                    target_type = table.Column<string>(type: "text", nullable: false),
                    target_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    linked_from = table.Column<string>(type: "text", nullable: false),
                    linked_to = table.Column<string>(type: "text", nullable: true),
                    linked_by = table.Column<string>(type: "text", nullable: true),
                    unlinked_by = table.Column<string>(type: "text", nullable: true),
                    unlink_reason = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_tracking_links", x => x.id);
                    table.CheckConstraint("ck_tracking_links_0", "target_type IN ('asset','tank','vehicle')");
                });

            migrationBuilder.CreateTable(
                name: "tracking_points",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    device_id = table.Column<string>(type: "text", nullable: false),
                    target_type = table.Column<string>(type: "text", nullable: true),
                    target_id = table.Column<string>(type: "text", nullable: true),
                    company_id = table.Column<string>(type: "text", nullable: true),
                    measured_at = table.Column<string>(type: "text", nullable: false),
                    received_at = table.Column<string>(type: "text", nullable: false),
                    lat = table.Column<double>(type: "double precision", nullable: true),
                    lng = table.Column<double>(type: "double precision", nullable: true),
                    valid = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    speed_kmh = table.Column<double>(type: "double precision", nullable: true),
                    heading = table.Column<double>(type: "double precision", nullable: true),
                    accuracy_m = table.Column<double>(type: "double precision", nullable: true),
                    ignition = table.Column<long>(type: "bigint", nullable: true),
                    battery_pct = table.Column<double>(type: "double precision", nullable: true),
                    engine_hours = table.Column<double>(type: "double precision", nullable: true),
                    extra_json = table.Column<string>(type: "text", nullable: true),
                    msg_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_tracking_points", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "tracking_providers",
                columns: table => new
                {
                    key = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    adapter = table.Column<string>(type: "text", nullable: false),
                    secret = table.Column<string>(type: "text", nullable: false),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    last_seen_at = table.Column<string>(type: "text", nullable: true),
                    received = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    rejected = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    note = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_tracking_providers", x => x.key);
                });

            migrationBuilder.CreateTable(
                name: "tracking_requests",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    requested_by = table.Column<string>(type: "text", nullable: true),
                    targets_json = table.Column<string>(type: "text", nullable: false),
                    note = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    created_at = table.Column<string>(type: "text", nullable: false),
                    decided_by = table.Column<string>(type: "text", nullable: true),
                    decided_at = table.Column<string>(type: "text", nullable: true),
                    decision_note = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_tracking_requests", x => x.id);
                    table.CheckConstraint("ck_tracking_requests_0", "status IN ('pending','in_progress','active','rejected','cancelled')");
                });

            migrationBuilder.CreateTable(
                name: "user_2fa",
                columns: table => new
                {
                    user_id = table.Column<string>(type: "text", nullable: false),
                    secret_enc = table.Column<string>(type: "text", nullable: false),
                    enabled = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    enabled_at = table.Column<string>(type: "text", nullable: true),
                    recovery_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                    last_step = table.Column<long>(type: "bigint", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_user_2fa", x => x.user_id);
                });

            migrationBuilder.CreateTable(
                name: "users",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    email = table.Column<string>(type: "text", nullable: false),
                    phone = table.Column<string>(type: "text", nullable: true),
                    password_hash = table.Column<string>(type: "text", nullable: false),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_users", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "work_orders",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    no = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    target_type = table.Column<string>(type: "text", nullable: false),
                    target_id = table.Column<string>(type: "text", nullable: false),
                    title = table.Column<string>(type: "text", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "open"),
                    opened_by = table.Column<string>(type: "text", nullable: true),
                    opened_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    closed_at = table.Column<string>(type: "text", nullable: true),
                    closed_by = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_work_orders", x => x.id);
                    table.CheckConstraint("ck_work_orders_0", "status IN ('open','closed','cancelled')");
                });

            migrationBuilder.CreateTable(
                name: "aramco_authorizations",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    aramco_customer_no = table.Column<string>(type: "text", nullable: false),
                    authorized_name = table.Column<string>(type: "text", nullable: false),
                    letter_file_id = table.Column<string>(type: "text", nullable: true),
                    branches = table.Column<string>(type: "text", nullable: true),
                    loading_points = table.Column<string>(type: "text", nullable: true),
                    valid_until = table.Column<string>(type: "text", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    submitted_by = table.Column<string>(type: "text", nullable: true),
                    reviewed_by = table.Column<string>(type: "text", nullable: true),
                    reviewed_at = table.Column<string>(type: "text", nullable: true),
                    review_note = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_aramco_authorizations", x => x.id);
                    table.CheckConstraint("ck_aramco_authorizations_0", "status IN ('pending','approved','rejected','revoked')");
                    table.ForeignKey(
                        name: "fk_aramco_authorizations_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "balance_pools",
                columns: table => new
                {
                    company_id = table.Column<string>(type: "text", nullable: false),
                    branch_id = table.Column<string>(type: "text", nullable: false, defaultValue: ""),
                    pool_ml = table.Column<long>(type: "bigint", nullable: false),
                    updated_by = table.Column<string>(type: "text", nullable: true),
                    updated_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_balance_pools", x => new { x.company_id, x.branch_id });
                    table.CheckConstraint("ck_balance_pools_0", "pool_ml >= 0");
                    table.ForeignKey(
                        name: "fk_balance_pools_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "branches",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    city = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_branches", x => x.id);
                    table.ForeignKey(
                        name: "fk_branches_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "carrier_coverage",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    @ref = table.Column<string>(name: "ref", type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_carrier_coverage", x => x.id);
                    table.CheckConstraint("ck_carrier_coverage_0", "kind IN ('loading','delivery')");
                    table.ForeignKey(
                        name: "fk_carrier_coverage_0",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "company_documents",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    doc_type = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: true),
                    expires_at = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    reviewed_by = table.Column<string>(type: "text", nullable: true),
                    reviewed_at = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_company_documents", x => x.id);
                    table.CheckConstraint("ck_company_documents_0", "status IN ('pending','approved','rejected','expired')");
                    table.ForeignKey(
                        name: "fk_company_documents_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "contracts",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    client_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    type = table.Column<string>(type: "text", nullable: false),
                    start_date = table.Column<string>(type: "text", nullable: false),
                    end_date = table.Column<string>(type: "text", nullable: false),
                    guaranteed_trips_per_month = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    sla_on_time_pct = table.Column<long>(type: "bigint", nullable: false, defaultValue: 95L),
                    delivery_window_hours = table.Column<long>(type: "bigint", nullable: false, defaultValue: 8L),
                    auto_renew = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    allow_backup_carrier = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    max_backup_price_diff_pct = table.Column<long>(type: "bigint", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending_carrier"),
                    notes = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    accepted_by = table.Column<string>(type: "text", nullable: true),
                    accepted_at = table.Column<string>(type: "text", nullable: true),
                    decision_reason = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_contracts", x => x.id);
                    table.CheckConstraint("ck_contracts_0", "type IN ('monthly','annual')");
                    table.CheckConstraint("ck_contracts_1", "status IN ('pending_carrier','active','rejected','terminated')");
                    table.ForeignKey(
                        name: "fk_contracts_0",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_contracts_1",
                        column: x => x.client_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "cost_centers",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    code = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_cost_centers", x => x.id);
                    table.ForeignKey(
                        name: "fk_cost_centers_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "credit_accounts",
                columns: table => new
                {
                    company_id = table.Column<string>(type: "text", nullable: false),
                    limit_halalas = table.Column<long>(type: "bigint", nullable: false),
                    terms_days = table.Column<long>(type: "bigint", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "active"),
                    approved_by = table.Column<string>(type: "text", nullable: true),
                    approved_at = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_credit_accounts", x => x.company_id);
                    table.CheckConstraint("ck_credit_accounts_0", "limit_halalas >= 0");
                    table.CheckConstraint("ck_credit_accounts_1", "terms_days BETWEEN 1 AND 180");
                    table.CheckConstraint("ck_credit_accounts_2", "status IN ('active','suspended')");
                    table.ForeignKey(
                        name: "fk_credit_accounts_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "favorite_carriers",
                columns: table => new
                {
                    client_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_favorite_carriers", x => new { x.client_id, x.carrier_id });
                    table.ForeignKey(
                        name: "fk_favorite_carriers_0",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_favorite_carriers_1",
                        column: x => x.client_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "invitations",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    email = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: true),
                    phone = table.Column<string>(type: "text", nullable: true),
                    role = table.Column<string>(type: "text", nullable: false),
                    scope_branch_id = table.Column<string>(type: "text", nullable: true),
                    scope_project_id = table.Column<string>(type: "text", nullable: true),
                    token = table.Column<string>(type: "text", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    invited_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    expires_at = table.Column<string>(type: "text", nullable: false),
                    accepted_at = table.Column<string>(type: "text", nullable: true),
                    membership_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_invitations", x => x.id);
                    table.CheckConstraint("ck_invitations_0", "status IN ('pending','accepted','revoked','expired')");
                    table.ForeignKey(
                        name: "fk_invitations_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "purchase_orders",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    po_ref = table.Column<string>(type: "text", nullable: false),
                    title = table.Column<string>(type: "text", nullable: true),
                    supplier = table.Column<string>(type: "text", nullable: true),
                    product = table.Column<string>(type: "text", nullable: false),
                    total_ml = table.Column<long>(type: "bigint", nullable: false),
                    price_halalas_per_l = table.Column<long>(type: "bigint", nullable: true),
                    valid_from = table.Column<string>(type: "text", nullable: true),
                    valid_to = table.Column<string>(type: "text", nullable: false),
                    alert_pct = table.Column<long>(type: "bigint", nullable: false, defaultValue: 20L),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "active"),
                    note = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    closed_by = table.Column<string>(type: "text", nullable: true),
                    closed_at = table.Column<string>(type: "text", nullable: true),
                    close_reason = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_purchase_orders", x => x.id);
                    table.CheckConstraint("ck_purchase_orders_0", "total_ml > 0");
                    table.CheckConstraint("ck_purchase_orders_1", "status IN ('draft','active','closed')");
                    table.ForeignKey(
                        name: "fk_purchase_orders_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "qr_codes",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    ref_id = table.Column<string>(type: "text", nullable: false),
                    token = table.Column<string>(type: "text", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "active"),
                    issued_by = table.Column<string>(type: "text", nullable: true),
                    issued_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    disabled_by = table.Column<string>(type: "text", nullable: true),
                    disabled_at = table.Column<string>(type: "text", nullable: true),
                    disable_reason = table.Column<string>(type: "text", nullable: true),
                    prints = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    last_printed_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_qr_codes", x => x.id);
                    table.CheckConstraint("ck_qr_codes_0", "kind IN ('asset','tank')");
                    table.CheckConstraint("ck_qr_codes_1", "status IN ('active','disabled')");
                    table.ForeignKey(
                        name: "fk_qr_codes_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "vehicles",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    plate = table.Column<string>(type: "text", nullable: false),
                    capacity_ml = table.Column<long>(type: "bigint", nullable: false),
                    products = table.Column<string>(type: "text", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "active"),
                    docs_valid_until = table.Column<string>(type: "text", nullable: true),
                    vehicle_type = table.Column<string>(type: "text", nullable: true),
                    make = table.Column<string>(type: "text", nullable: true),
                    model = table.Column<string>(type: "text", nullable: true),
                    internal_no = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_vehicles", x => x.id);
                    table.CheckConstraint("ck_vehicles_0", "status IN ('active','maintenance','suspended')");
                    table.ForeignKey(
                        name: "fk_vehicles_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "wallet_ledger",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    kind = table.Column<string>(type: "text", nullable: false),
                    amount_halalas = table.Column<long>(type: "bigint", nullable: false),
                    ref_type = table.Column<string>(type: "text", nullable: true),
                    ref_id = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_wallet_ledger", x => x.id);
                    table.CheckConstraint("ck_wallet_ledger_0", "kind IN ('topup','allocate','return','hold','release','capture','withdraw')");
                    table.ForeignKey(
                        name: "fk_wallet_ledger_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "wallet_topups",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    amount_halalas = table.Column<long>(type: "bigint", nullable: false),
                    method = table.Column<string>(type: "text", nullable: false, defaultValue: "bank_transfer"),
                    bank_ref = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    requested_by = table.Column<string>(type: "text", nullable: true),
                    decided_by = table.Column<string>(type: "text", nullable: true),
                    decided_at = table.Column<string>(type: "text", nullable: true),
                    decision_note = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    bank_account_id = table.Column<string>(type: "text", nullable: true),
                    transfer_date = table.Column<string>(type: "text", nullable: true),
                    receipt_path = table.Column<string>(type: "text", nullable: true),
                    receipt_name = table.Column<string>(type: "text", nullable: true),
                    receipt_type = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_wallet_topups", x => x.id);
                    table.CheckConstraint("ck_wallet_topups_0", "amount_halalas > 0");
                    table.CheckConstraint("ck_wallet_topups_1", "status IN ('pending','approved','rejected')");
                    table.ForeignKey(
                        name: "fk_wallet_topups_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "client_loading_points",
                columns: table => new
                {
                    client_id = table.Column<string>(type: "text", nullable: false),
                    loading_point_id = table.Column<string>(type: "text", nullable: false),
                    products = table.Column<string>(type: "text", nullable: false),
                    aramco_customer_no = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_client_loading_points", x => new { x.client_id, x.loading_point_id });
                    table.ForeignKey(
                        name: "fk_client_loading_points_0",
                        column: x => x.loading_point_id,
                        principalTable: "loading_points",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_client_loading_points_1",
                        column: x => x.client_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "route_prices",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    loading_point_id = table.Column<string>(type: "text", nullable: false),
                    delivery_city = table.Column<string>(type: "text", nullable: false),
                    product = table.Column<string>(type: "text", nullable: false),
                    pricing_type = table.Column<string>(type: "text", nullable: false),
                    price_halalas = table.Column<long>(type: "bigint", nullable: false),
                    waiting_fee_halalas_per_hour = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    cancel_fee_halalas = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    free_waiting_hours = table.Column<long>(type: "bigint", nullable: false, defaultValue: 2L),
                    accept_within_minutes = table.Column<long>(type: "bigint", nullable: false, defaultValue: 120L),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_route_prices", x => x.id);
                    table.CheckConstraint("ck_route_prices_0", "pricing_type IN ('fixed','per_1000l')");
                    table.ForeignKey(
                        name: "fk_route_prices_0",
                        column: x => x.loading_point_id,
                        principalTable: "loading_points",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_route_prices_1",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "drivers",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: true),
                    name = table.Column<string>(type: "text", nullable: false),
                    phone = table.Column<string>(type: "text", nullable: true),
                    license_no = table.Column<string>(type: "text", nullable: true),
                    license_expiry = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "active"),
                    national_id = table.Column<string>(type: "text", nullable: true),
                    internal_no = table.Column<string>(type: "text", nullable: true),
                    activation_code = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_drivers", x => x.id);
                    table.CheckConstraint("ck_drivers_0", "status IN ('active','suspended')");
                    table.ForeignKey(
                        name: "fk_drivers_0",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_drivers_1",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "files",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    original_name = table.Column<string>(type: "text", nullable: true),
                    mime = table.Column<string>(type: "text", nullable: true),
                    size = table.Column<long>(type: "bigint", nullable: true),
                    storage_path = table.Column<string>(type: "text", nullable: false),
                    sha256 = table.Column<string>(type: "text", nullable: false),
                    scan_status = table.Column<string>(type: "text", nullable: false, defaultValue: "clean"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_files", x => x.id);
                    table.ForeignKey(
                        name: "fk_files_0",
                        column: x => x.created_by,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_files_1",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "follow_ups",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    entity_type = table.Column<string>(type: "text", nullable: false),
                    entity_id = table.Column<string>(type: "text", nullable: false),
                    assignee_user_id = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "open"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    closed_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_follow_ups", x => x.id);
                    table.CheckConstraint("ck_follow_ups_0", "entity_type IN ('order','trip','company','document')");
                    table.CheckConstraint("ck_follow_ups_1", "status IN ('open','done')");
                    table.ForeignKey(
                        name: "fk_follow_ups_0",
                        column: x => x.assignee_user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "memberships",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    role = table.Column<string>(type: "text", nullable: false),
                    scope_project_id = table.Column<string>(type: "text", nullable: true),
                    scope_site_id = table.Column<string>(type: "text", nullable: true),
                    approval_limit_halalas = table.Column<long>(type: "bigint", nullable: true),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    scope_branch_id = table.Column<string>(type: "text", nullable: true),
                    suspended_at = table.Column<string>(type: "text", nullable: true),
                    suspended_by = table.Column<string>(type: "text", nullable: true),
                    suspend_reason = table.Column<string>(type: "text", nullable: true),
                    invited_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_memberships", x => x.id);
                    table.CheckConstraint("ck_memberships_0", "role IN ('client_admin','procurement','project_manager','fuel_supervisor','finance',                                      'carrier_admin','dispatcher','driver','site_receiver','platform_admin','platform_ops','platform_reviewer','platform_support','supplier_admin','hr_officer','employee','storekeeper','line_manager')");
                    table.ForeignKey(
                        name: "fk_memberships_0",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_memberships_1",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "credit_branch_caps",
                columns: table => new
                {
                    company_id = table.Column<string>(type: "text", nullable: false),
                    branch_id = table.Column<string>(type: "text", nullable: false),
                    cap_halalas = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_credit_branch_caps", x => new { x.company_id, x.branch_id });
                    table.CheckConstraint("ck_credit_branch_caps_0", "cap_halalas >= 0");
                    table.ForeignKey(
                        name: "fk_credit_branch_caps_0",
                        column: x => x.branch_id,
                        principalTable: "branches",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_credit_branch_caps_1",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "capacity_reservations",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    client_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    contract_id = table.Column<string>(type: "text", nullable: true),
                    delivery_city = table.Column<string>(type: "text", nullable: false),
                    product = table.Column<string>(type: "text", nullable: false),
                    period_start = table.Column<string>(type: "text", nullable: false),
                    period_end = table.Column<string>(type: "text", nullable: false),
                    trips = table.Column<long>(type: "bigint", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending_carrier"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    confirmed_by = table.Column<string>(type: "text", nullable: true),
                    confirmed_at = table.Column<string>(type: "text", nullable: true),
                    decision_reason = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_capacity_reservations", x => x.id);
                    table.CheckConstraint("ck_capacity_reservations_0", "trips > 0");
                    table.CheckConstraint("ck_capacity_reservations_1", "status IN ('pending_carrier','confirmed','rejected','cancelled')");
                    table.ForeignKey(
                        name: "fk_capacity_reservations_0",
                        column: x => x.contract_id,
                        principalTable: "contracts",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_capacity_reservations_1",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_capacity_reservations_2",
                        column: x => x.client_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "contract_rates",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    contract_id = table.Column<string>(type: "text", nullable: false),
                    loading_point_id = table.Column<string>(type: "text", nullable: false),
                    delivery_city = table.Column<string>(type: "text", nullable: false),
                    product = table.Column<string>(type: "text", nullable: false),
                    pricing_type = table.Column<string>(type: "text", nullable: false),
                    price_halalas = table.Column<long>(type: "bigint", nullable: false),
                    waiting_fee_halalas_per_hour = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    cancel_fee_halalas = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    free_waiting_hours = table.Column<long>(type: "bigint", nullable: false, defaultValue: 2L),
                    accept_within_minutes = table.Column<long>(type: "bigint", nullable: false, defaultValue: 60L)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_contract_rates", x => x.id);
                    table.CheckConstraint("ck_contract_rates_0", "pricing_type IN ('fixed','per_1000l')");
                    table.ForeignKey(
                        name: "fk_contract_rates_0",
                        column: x => x.loading_point_id,
                        principalTable: "loading_points",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_contract_rates_1",
                        column: x => x.contract_id,
                        principalTable: "contracts",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "trip_packages",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    client_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    contract_id = table.Column<string>(type: "text", nullable: true),
                    loading_point_id = table.Column<string>(type: "text", nullable: false),
                    delivery_city = table.Column<string>(type: "text", nullable: false),
                    product = table.Column<string>(type: "text", nullable: false),
                    max_liters_per_trip_ml = table.Column<long>(type: "bigint", nullable: false),
                    total_trips = table.Column<long>(type: "bigint", nullable: false),
                    price_halalas = table.Column<long>(type: "bigint", nullable: false),
                    start_date = table.Column<string>(type: "text", nullable: false),
                    expiry_date = table.Column<string>(type: "text", nullable: false),
                    late_cancel_consumes = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending_carrier"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    accepted_by = table.Column<string>(type: "text", nullable: true),
                    accepted_at = table.Column<string>(type: "text", nullable: true),
                    decision_reason = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_trip_packages", x => x.id);
                    table.CheckConstraint("ck_trip_packages_0", "total_trips > 0");
                    table.CheckConstraint("ck_trip_packages_1", "status IN ('pending_carrier','active','rejected','cancelled')");
                    table.ForeignKey(
                        name: "fk_trip_packages_0",
                        column: x => x.loading_point_id,
                        principalTable: "loading_points",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trip_packages_1",
                        column: x => x.contract_id,
                        principalTable: "contracts",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trip_packages_2",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trip_packages_3",
                        column: x => x.client_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "projects",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    branch_id = table.Column<string>(type: "text", nullable: true),
                    code = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    cost_center_id = table.Column<string>(type: "text", nullable: true),
                    budget_ml = table.Column<long>(type: "bigint", nullable: true),
                    budget_halalas = table.Column<long>(type: "bigint", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "active")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_projects", x => x.id);
                    table.ForeignKey(
                        name: "fk_projects_0",
                        column: x => x.cost_center_id,
                        principalTable: "cost_centers",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_projects_1",
                        column: x => x.branch_id,
                        principalTable: "branches",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_projects_2",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "aramco_documents",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    file_id = table.Column<string>(type: "text", nullable: false),
                    version = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    doc_number = table.Column<string>(type: "text", nullable: true),
                    loading_point_id = table.Column<string>(type: "text", nullable: true),
                    product = table.Column<string>(type: "text", nullable: true),
                    authorized_ml = table.Column<long>(type: "bigint", nullable: true),
                    issue_date = table.Column<string>(type: "text", nullable: true),
                    expiry_date = table.Column<string>(type: "text", nullable: true),
                    extraction_json = table.Column<string>(type: "text", nullable: true),
                    duplicate_of = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "review"),
                    approved_by = table.Column<string>(type: "text", nullable: true),
                    approved_at = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_aramco_documents", x => x.id);
                    table.CheckConstraint("ck_aramco_documents_0", "status IN ('review','approved','rejected')");
                    table.ForeignKey(
                        name: "fk_aramco_documents_0",
                        column: x => x.loading_point_id,
                        principalTable: "loading_points",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_aramco_documents_1",
                        column: x => x.file_id,
                        principalTable: "files",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_aramco_documents_2",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "file_access_log",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    file_id = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    action = table.Column<string>(type: "text", nullable: false),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_file_access_log", x => x.id);
                    table.ForeignKey(
                        name: "fk_file_access_log_0",
                        column: x => x.file_id,
                        principalTable: "files",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "sessions",
                columns: table => new
                {
                    token = table.Column<string>(type: "text", nullable: false),
                    user_id = table.Column<string>(type: "text", nullable: false),
                    membership_id = table.Column<string>(type: "text", nullable: false),
                    expires_at = table.Column<string>(type: "text", nullable: false),
                    restricted = table.Column<string>(type: "text", nullable: true),
                    login_id = table.Column<string>(type: "text", nullable: true),
                    support_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_sessions", x => x.token);
                    table.ForeignKey(
                        name: "fk_sessions_0",
                        column: x => x.membership_id,
                        principalTable: "memberships",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_sessions_1",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "capacity_allocations",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    reservation_id = table.Column<string>(type: "text", nullable: false),
                    project_id = table.Column<string>(type: "text", nullable: false),
                    trips = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_capacity_allocations", x => x.id);
                    table.CheckConstraint("ck_capacity_allocations_0", "trips >= 0");
                    table.ForeignKey(
                        name: "fk_capacity_allocations_0",
                        column: x => x.project_id,
                        principalTable: "projects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_capacity_allocations_1",
                        column: x => x.reservation_id,
                        principalTable: "capacity_reservations",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "package_allocations",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    package_id = table.Column<string>(type: "text", nullable: false),
                    project_id = table.Column<string>(type: "text", nullable: false),
                    trips = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_package_allocations", x => x.id);
                    table.CheckConstraint("ck_package_allocations_0", "trips >= 0");
                    table.ForeignKey(
                        name: "fk_package_allocations_0",
                        column: x => x.project_id,
                        principalTable: "projects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_package_allocations_1",
                        column: x => x.package_id,
                        principalTable: "trip_packages",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "po_allocations",
                columns: table => new
                {
                    po_id = table.Column<string>(type: "text", nullable: false),
                    project_id = table.Column<string>(type: "text", nullable: false),
                    allocated_ml = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_po_allocations", x => new { x.po_id, x.project_id });
                    table.CheckConstraint("ck_po_allocations_0", "allocated_ml > 0");
                    table.ForeignKey(
                        name: "fk_po_allocations_0",
                        column: x => x.project_id,
                        principalTable: "projects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_po_allocations_1",
                        column: x => x.po_id,
                        principalTable: "purchase_orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "preferred_carriers",
                columns: table => new
                {
                    client_id = table.Column<string>(type: "text", nullable: false),
                    project_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    priority = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    created_by = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_preferred_carriers", x => new { x.client_id, x.project_id, x.carrier_id });
                    table.ForeignKey(
                        name: "fk_preferred_carriers_0",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_preferred_carriers_1",
                        column: x => x.project_id,
                        principalTable: "projects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_preferred_carriers_2",
                        column: x => x.client_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "sites",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    name = table.Column<string>(type: "text", nullable: false),
                    city = table.Column<string>(type: "text", nullable: false),
                    lat = table.Column<double>(type: "double precision", nullable: true),
                    lng = table.Column<double>(type: "double precision", nullable: true),
                    receiver_name = table.Column<string>(type: "text", nullable: true),
                    receiver_phone = table.Column<string>(type: "text", nullable: true),
                    access_notes = table.Column<string>(type: "text", nullable: true),
                    gate_lat = table.Column<double>(type: "double precision", nullable: true),
                    gate_lng = table.Column<double>(type: "double precision", nullable: true),
                    receiving_hours = table.Column<string>(type: "text", nullable: true),
                    receiving_days = table.Column<string>(type: "text", nullable: true),
                    access_updated_at = table.Column<string>(type: "text", nullable: true),
                    access_updated_by = table.Column<string>(type: "text", nullable: true),
                    max_trucks_per_hour = table.Column<long>(type: "bigint", nullable: false, defaultValue: 2L)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_sites", x => x.id);
                    table.ForeignKey(
                        name: "fk_sites_0",
                        column: x => x.project_id,
                        principalTable: "projects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_sites_1",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "orders",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: false),
                    product = table.Column<string>(type: "text", nullable: false),
                    quantity_ml = table.Column<long>(type: "bigint", nullable: false),
                    loading_point_id = table.Column<string>(type: "text", nullable: false),
                    aramco_document_id = table.Column<string>(type: "text", nullable: true),
                    requested_date = table.Column<string>(type: "text", nullable: false),
                    window_start = table.Column<string>(type: "text", nullable: true),
                    window_end = table.Column<string>(type: "text", nullable: true),
                    carrier_id = table.Column<string>(type: "text", nullable: true),
                    route_price_id = table.Column<string>(type: "text", nullable: true),
                    price_snapshot_json = table.Column<string>(type: "text", nullable: true),
                    transport_halalas = table.Column<long>(type: "bigint", nullable: true),
                    fuel_price_halalas_per_l = table.Column<long>(type: "bigint", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending_carrier"),
                    idempotency_key = table.Column<string>(type: "text", nullable: true),
                    notes = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    promo_code = table.Column<string>(type: "text", nullable: true),
                    contract_id = table.Column<string>(type: "text", nullable: true),
                    contract_rate_id = table.Column<string>(type: "text", nullable: true),
                    package_id = table.Column<string>(type: "text", nullable: true),
                    reservation_id = table.Column<string>(type: "text", nullable: true),
                    quote_request_id = table.Column<string>(type: "text", nullable: true),
                    po_id = table.Column<string>(type: "text", nullable: true),
                    recurring_id = table.Column<string>(type: "text", nullable: true),
                    payment_method = table.Column<string>(type: "text", nullable: true),
                    payment_branch_id = table.Column<string>(type: "text", nullable: true),
                    payment_hold_halalas = table.Column<long>(type: "bigint", nullable: true),
                    aramco_booking_status = table.Column<string>(type: "text", nullable: true),
                    aramco_booking_mode = table.Column<string>(type: "text", nullable: true),
                    aramco_booking_ref = table.Column<string>(type: "text", nullable: true),
                    aramco_booked_by = table.Column<string>(type: "text", nullable: true),
                    aramco_booked_at = table.Column<string>(type: "text", nullable: true),
                    aramco_booking_note = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_orders", x => x.id);
                    table.CheckConstraint("ck_orders_0", "status IN ('pending_carrier','accepted','in_progress','completed','cancelled','rejected')");
                    table.ForeignKey(
                        name: "fk_orders_0",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_orders_1",
                        column: x => x.aramco_document_id,
                        principalTable: "aramco_documents",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_orders_2",
                        column: x => x.loading_point_id,
                        principalTable: "loading_points",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_orders_3",
                        column: x => x.project_id,
                        principalTable: "projects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_orders_4",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "assets",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    code = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    category = table.Column<string>(type: "text", nullable: false),
                    fuel_type = table.Column<string>(type: "text", nullable: false),
                    plate_or_serial = table.Column<string>(type: "text", nullable: true),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    site_id = table.Column<string>(type: "text", nullable: true),
                    cost_center_id = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "active"),
                    tank_capacity_ml = table.Column<long>(type: "bigint", nullable: true),
                    meter_type = table.Column<string>(type: "text", nullable: false, defaultValue: "none"),
                    per_tx_limit_ml = table.Column<long>(type: "bigint", nullable: true),
                    daily_limit_ml = table.Column<long>(type: "bigint", nullable: true),
                    monthly_limit_ml = table.Column<long>(type: "bigint", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    ref_rate = table.Column<double>(type: "double precision", nullable: true),
                    balance_ml = table.Column<long>(type: "bigint", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_assets", x => x.id);
                    table.CheckConstraint("ck_assets_0", "category IN ('heavy_equipment','generator','vehicle','fixed')");
                    table.CheckConstraint("ck_assets_1", "status IN ('active','inactive','maintenance')");
                    table.CheckConstraint("ck_assets_2", "meter_type IN ('km','hours','none')");
                    table.ForeignKey(
                        name: "fk_assets_0",
                        column: x => x.cost_center_id,
                        principalTable: "cost_centers",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_assets_1",
                        column: x => x.site_id,
                        principalTable: "sites",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_assets_2",
                        column: x => x.project_id,
                        principalTable: "projects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_assets_3",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "quote_requests",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    client_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    loading_point_id = table.Column<string>(type: "text", nullable: false),
                    delivery_city = table.Column<string>(type: "text", nullable: false),
                    site_id = table.Column<string>(type: "text", nullable: true),
                    product = table.Column<string>(type: "text", nullable: false),
                    quantity_ml = table.Column<long>(type: "bigint", nullable: false),
                    requested_date = table.Column<string>(type: "text", nullable: false),
                    window_start = table.Column<string>(type: "text", nullable: true),
                    window_end = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    price_halalas = table.Column<long>(type: "bigint", nullable: true),
                    valid_until = table.Column<string>(type: "text", nullable: true),
                    earliest_date = table.Column<string>(type: "text", nullable: true),
                    carrier_note = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    responded_by = table.Column<string>(type: "text", nullable: true),
                    responded_at = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_quote_requests", x => x.id);
                    table.CheckConstraint("ck_quote_requests_0", "status IN ('pending','quoted','declined','used','expired')");
                    table.ForeignKey(
                        name: "fk_quote_requests_0",
                        column: x => x.site_id,
                        principalTable: "sites",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_quote_requests_1",
                        column: x => x.loading_point_id,
                        principalTable: "loading_points",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_quote_requests_2",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_quote_requests_3",
                        column: x => x.client_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "tanks",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    site_id = table.Column<string>(type: "text", nullable: false),
                    code = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    product = table.Column<string>(type: "text", nullable: false),
                    capacity_ml = table.Column<long>(type: "bigint", nullable: false),
                    reorder_ml = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    reading_source = table.Column<string>(type: "text", nullable: false, defaultValue: "manual"),
                    responsible_user_id = table.Column<string>(type: "text", nullable: true),
                    mobile = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    plate = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_tanks", x => x.id);
                    table.ForeignKey(
                        name: "fk_tanks_0",
                        column: x => x.site_id,
                        principalTable: "sites",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_tanks_1",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "offer_counters",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    order_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    proposed_date = table.Column<string>(type: "text", nullable: true),
                    window_start = table.Column<string>(type: "text", nullable: true),
                    window_end = table.Column<string>(type: "text", nullable: true),
                    proposed_ml = table.Column<long>(type: "bigint", nullable: true),
                    price_halalas = table.Column<long>(type: "bigint", nullable: false),
                    note = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    decided_by = table.Column<string>(type: "text", nullable: true),
                    decided_at = table.Column<string>(type: "text", nullable: true),
                    decision_note = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_offer_counters", x => x.id);
                    table.CheckConstraint("ck_offer_counters_0", "status IN ('pending','accepted','declined','superseded')");
                    table.ForeignKey(
                        name: "fk_offer_counters_0",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_offer_counters_1",
                        column: x => x.order_id,
                        principalTable: "orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "order_offers",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    order_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    route_price_id = table.Column<string>(type: "text", nullable: true),
                    quote_json = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    deadline = table.Column<string>(type: "text", nullable: true),
                    sent_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    responded_at = table.Column<string>(type: "text", nullable: true),
                    responded_by = table.Column<string>(type: "text", nullable: true),
                    reason = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_order_offers", x => x.id);
                    table.CheckConstraint("ck_order_offers_0", "status IN ('pending','accepted','rejected','withdrawn','expired')");
                    table.ForeignKey(
                        name: "fk_order_offers_0",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_order_offers_1",
                        column: x => x.order_id,
                        principalTable: "orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "supply_offers",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    supplier_id = table.Column<string>(type: "text", nullable: false),
                    client_id = table.Column<string>(type: "text", nullable: false),
                    order_id = table.Column<string>(type: "text", nullable: true),
                    carrier_id = table.Column<string>(type: "text", nullable: true),
                    product = table.Column<string>(type: "text", nullable: false),
                    quantity_ml = table.Column<long>(type: "bigint", nullable: false),
                    fuel_price_halalas_per_l = table.Column<long>(type: "bigint", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    invoiced_halalas = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    paid_halalas = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    responded_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_supply_offers", x => x.id);
                    table.CheckConstraint("ck_supply_offers_0", "status IN ('pending','accepted','rejected','delivered','expired')");
                    table.ForeignKey(
                        name: "fk_supply_offers_0",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_supply_offers_1",
                        column: x => x.order_id,
                        principalTable: "orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_supply_offers_2",
                        column: x => x.client_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_supply_offers_3",
                        column: x => x.supplier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "trips",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    order_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    vehicle_id = table.Column<string>(type: "text", nullable: true),
                    driver_id = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "awaiting_acceptance"),
                    planned_start = table.Column<string>(type: "text", nullable: false),
                    planned_end = table.Column<string>(type: "text", nullable: false),
                    window_start = table.Column<string>(type: "text", nullable: true),
                    window_end = table.Column<string>(type: "text", nullable: true),
                    accept_deadline = table.Column<string>(type: "text", nullable: true),
                    loaded_ml = table.Column<long>(type: "bigint", nullable: true),
                    load_measure_method = table.Column<string>(type: "text", nullable: true),
                    reject_reason = table.Column<string>(type: "text", nullable: true),
                    cancel_reason = table.Column<string>(type: "text", nullable: true),
                    accepted_at = table.Column<string>(type: "text", nullable: true),
                    assigned_at = table.Column<string>(type: "text", nullable: true),
                    loaded_at = table.Column<string>(type: "text", nullable: true),
                    delivered_at = table.Column<string>(type: "text", nullable: true),
                    closed_at = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_trips", x => x.id);
                    table.CheckConstraint("ck_trips_0", "status IN (     'awaiting_acceptance','awaiting_assignment','assigned','to_loading','at_loading','loaded',     'to_delivery','at_site','delivered','under_review','closed','cancelled','rejected','on_hold')");
                    table.ForeignKey(
                        name: "fk_trips_0",
                        column: x => x.driver_id,
                        principalTable: "drivers",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trips_1",
                        column: x => x.vehicle_id,
                        principalTable: "vehicles",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trips_2",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trips_3",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trips_4",
                        column: x => x.order_id,
                        principalTable: "orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "asset_assignments",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    asset_id = table.Column<string>(type: "text", nullable: false),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    site_id = table.Column<string>(type: "text", nullable: true),
                    cost_center_id = table.Column<string>(type: "text", nullable: true),
                    effective_from = table.Column<string>(type: "text", nullable: false),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_asset_assignments", x => x.id);
                    table.ForeignKey(
                        name: "fk_asset_assignments_0",
                        column: x => x.asset_id,
                        principalTable: "assets",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "asset_balance_moves",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    asset_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    before_ml = table.Column<long>(type: "bigint", nullable: true),
                    after_ml = table.Column<long>(type: "bigint", nullable: true),
                    delta_ml = table.Column<long>(type: "bigint", nullable: false),
                    reason = table.Column<string>(type: "text", nullable: true),
                    ref_id = table.Column<string>(type: "text", nullable: true),
                    batch_id = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_asset_balance_moves", x => x.id);
                    table.CheckConstraint("ck_asset_balance_moves_0", "kind IN ('set','import','fueling','correction')");
                    table.ForeignKey(
                        name: "fk_asset_balance_moves_0",
                        column: x => x.asset_id,
                        principalTable: "assets",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_asset_balance_moves_1",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "maintenance_plans",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    asset_id = table.Column<string>(type: "text", nullable: false),
                    title = table.Column<string>(type: "text", nullable: false),
                    every_value = table.Column<double>(type: "double precision", nullable: false),
                    last_done_value = table.Column<double>(type: "double precision", nullable: false, defaultValue: 0.0),
                    last_done_at = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_maintenance_plans", x => x.id);
                    table.ForeignKey(
                        name: "fk_maintenance_plans_0",
                        column: x => x.asset_id,
                        principalTable: "assets",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_maintenance_plans_1",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "nfc_tags",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    uid = table.Column<string>(type: "text", nullable: false),
                    display_no = table.Column<string>(type: "text", nullable: false),
                    batch_no = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "in_custody"),
                    asset_id = table.Column<string>(type: "text", nullable: true),
                    custodian_user_id = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_nfc_tags", x => x.id);
                    table.CheckConstraint("ck_nfc_tags_0", "status IN ('in_custody','pending_activation','active','suspended','lost','damaged','replaced')");
                    table.ForeignKey(
                        name: "fk_nfc_tags_0",
                        column: x => x.asset_id,
                        principalTable: "assets",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_nfc_tags_1",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "dist_trips",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    bowser_id = table.Column<string>(type: "text", nullable: false),
                    source_tank_id = table.Column<string>(type: "text", nullable: false),
                    driver_user_id = table.Column<string>(type: "text", nullable: true),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    product = table.Column<string>(type: "text", nullable: false),
                    loaded_ml = table.Column<long>(type: "bigint", nullable: false),
                    out_at = table.Column<string>(type: "text", nullable: false),
                    returned_ml = table.Column<long>(type: "bigint", nullable: true),
                    return_at = table.Column<string>(type: "text", nullable: true),
                    dispensed_ml = table.Column<long>(type: "bigint", nullable: true),
                    variance_ml = table.Column<long>(type: "bigint", nullable: true),
                    variance_pct = table.Column<double>(type: "double precision", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "open"),
                    opened_by = table.Column<string>(type: "text", nullable: true),
                    closed_by = table.Column<string>(type: "text", nullable: true),
                    approved_by = table.Column<string>(type: "text", nullable: true),
                    approved_at = table.Column<string>(type: "text", nullable: true),
                    approve_reason = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_dist_trips", x => x.id);
                    table.CheckConstraint("ck_dist_trips_0", "loaded_ml > 0");
                    table.CheckConstraint("ck_dist_trips_1", "status IN ('open','closed_ok','closed_review','approved','cancelled')");
                    table.ForeignKey(
                        name: "fk_dist_trips_0",
                        column: x => x.project_id,
                        principalTable: "projects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_dist_trips_1",
                        column: x => x.driver_user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_dist_trips_2",
                        column: x => x.source_tank_id,
                        principalTable: "tanks",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_dist_trips_3",
                        column: x => x.bowser_id,
                        principalTable: "tanks",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_dist_trips_4",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "recurring_orders",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    site_id = table.Column<string>(type: "text", nullable: false),
                    tank_id = table.Column<string>(type: "text", nullable: true),
                    mode = table.Column<string>(type: "text", nullable: false, defaultValue: "tank"),
                    loading_point_id = table.Column<string>(type: "text", nullable: false),
                    product = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: true),
                    quantity_ml = table.Column<long>(type: "bigint", nullable: false),
                    every_days = table.Column<long>(type: "bigint", nullable: false),
                    window_start = table.Column<string>(type: "text", nullable: true),
                    window_end = table.Column<string>(type: "text", nullable: true),
                    next_date = table.Column<string>(type: "text", nullable: false),
                    active = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    last_order_id = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_recurring_orders", x => x.id);
                    table.CheckConstraint("ck_recurring_orders_0", "mode IN ('tank','direct')");
                    table.CheckConstraint("ck_recurring_orders_1", "every_days BETWEEN 1 AND 60");
                    table.ForeignKey(
                        name: "fk_recurring_orders_0",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_recurring_orders_1",
                        column: x => x.loading_point_id,
                        principalTable: "loading_points",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_recurring_orders_2",
                        column: x => x.tank_id,
                        principalTable: "tanks",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_recurring_orders_3",
                        column: x => x.site_id,
                        principalTable: "sites",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_recurring_orders_4",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "stock_counts",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    tank_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    book_ml = table.Column<long>(type: "bigint", nullable: false),
                    measured_ml = table.Column<long>(type: "bigint", nullable: false),
                    variance_ml = table.Column<long>(type: "bigint", nullable: false),
                    counted_by = table.Column<string>(type: "text", nullable: true),
                    counted_at = table.Column<string>(type: "text", nullable: false),
                    adjustment_movement_id = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_stock_counts", x => x.id);
                    table.CheckConstraint("ck_stock_counts_0", "status IN ('pending','approved','rejected')");
                    table.ForeignKey(
                        name: "fk_stock_counts_0",
                        column: x => x.tank_id,
                        principalTable: "tanks",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "assignment_history",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    trip_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: true),
                    vehicle_id = table.Column<string>(type: "text", nullable: true),
                    driver_id = table.Column<string>(type: "text", nullable: true),
                    action = table.Column<string>(type: "text", nullable: false),
                    reason = table.Column<string>(type: "text", nullable: true),
                    by_user = table.Column<string>(type: "text", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_assignment_history", x => x.id);
                    table.ForeignKey(
                        name: "fk_assignment_history_0",
                        column: x => x.trip_id,
                        principalTable: "trips",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "carrier_settlements",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    trip_id = table.Column<string>(type: "text", nullable: false),
                    amount_halalas = table.Column<long>(type: "bigint", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "due"),
                    due_at = table.Column<string>(type: "text", nullable: false),
                    paid_at = table.Column<string>(type: "text", nullable: true),
                    paid_by = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_carrier_settlements", x => x.id);
                    table.CheckConstraint("ck_carrier_settlements_0", "status IN ('due','paid')");
                    table.ForeignKey(
                        name: "fk_carrier_settlements_0",
                        column: x => x.trip_id,
                        principalTable: "trips",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_carrier_settlements_1",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "invoices",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    client_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    order_id = table.Column<string>(type: "text", nullable: false),
                    trip_id = table.Column<string>(type: "text", nullable: false),
                    transport_halalas = table.Column<long>(type: "bigint", nullable: false),
                    platform_fee_halalas = table.Column<long>(type: "bigint", nullable: false),
                    vat_halalas = table.Column<long>(type: "bigint", nullable: false),
                    total_halalas = table.Column<long>(type: "bigint", nullable: false),
                    paid_halalas = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "issued"),
                    issued_at = table.Column<string>(type: "text", nullable: false),
                    due_at = table.Column<string>(type: "text", nullable: true),
                    paid_at = table.Column<string>(type: "text", nullable: true),
                    discount_halalas = table.Column<long>(type: "bigint", nullable: false, defaultValue: 0L)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_invoices", x => x.id);
                    table.CheckConstraint("ck_invoices_0", "status IN ('issued','partially_paid','paid','void')");
                    table.ForeignKey(
                        name: "fk_invoices_0",
                        column: x => x.trip_id,
                        principalTable: "trips",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_invoices_1",
                        column: x => x.order_id,
                        principalTable: "orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_invoices_2",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_invoices_3",
                        column: x => x.client_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "package_ledger",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    package_id = table.Column<string>(type: "text", nullable: false),
                    trip_id = table.Column<string>(type: "text", nullable: false),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    kind = table.Column<string>(type: "text", nullable: false),
                    note = table.Column<string>(type: "text", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_package_ledger", x => x.id);
                    table.CheckConstraint("ck_package_ledger_0", "kind IN ('reserve','consume','release')");
                    table.ForeignKey(
                        name: "fk_package_ledger_0",
                        column: x => x.trip_id,
                        principalTable: "trips",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_package_ledger_1",
                        column: x => x.package_id,
                        principalTable: "trip_packages",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "trip_events",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    trip_id = table.Column<string>(type: "text", nullable: false),
                    stop_id = table.Column<string>(type: "text", nullable: true),
                    type = table.Column<string>(type: "text", nullable: false),
                    from_status = table.Column<string>(type: "text", nullable: true),
                    to_status = table.Column<string>(type: "text", nullable: true),
                    actor_user_id = table.Column<string>(type: "text", nullable: true),
                    actor_role = table.Column<string>(type: "text", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true),
                    lat = table.Column<double>(type: "double precision", nullable: true),
                    lng = table.Column<double>(type: "double precision", nullable: true),
                    captured_at = table.Column<string>(type: "text", nullable: true),
                    received_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    client_op_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_trip_events", x => x.id);
                    table.ForeignKey(
                        name: "fk_trip_events_0",
                        column: x => x.trip_id,
                        principalTable: "trips",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "trip_photos",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    trip_id = table.Column<string>(type: "text", nullable: false),
                    stop_id = table.Column<string>(type: "text", nullable: true),
                    kind = table.Column<string>(type: "text", nullable: false),
                    file_id = table.Column<string>(type: "text", nullable: false),
                    driver_id = table.Column<string>(type: "text", nullable: true),
                    lat = table.Column<double>(type: "double precision", nullable: true),
                    lng = table.Column<double>(type: "double precision", nullable: true),
                    captured_at = table.Column<string>(type: "text", nullable: true),
                    received_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    client_op_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_trip_photos", x => x.id);
                    table.CheckConstraint("ck_trip_photos_0", "kind IN ('before_loading','after_loading','before_unloading','after_unloading')");
                    table.ForeignKey(
                        name: "fk_trip_photos_0",
                        column: x => x.file_id,
                        principalTable: "files",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trip_photos_1",
                        column: x => x.trip_id,
                        principalTable: "trips",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "trip_ratings",
                columns: table => new
                {
                    trip_id = table.Column<string>(type: "text", nullable: false),
                    client_id = table.Column<string>(type: "text", nullable: false),
                    carrier_id = table.Column<string>(type: "text", nullable: false),
                    on_time = table.Column<long>(type: "bigint", nullable: false),
                    communication = table.Column<long>(type: "bigint", nullable: false),
                    documentation = table.Column<long>(type: "bigint", nullable: false),
                    comment = table.Column<string>(type: "text", nullable: true),
                    rated_by = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    safety = table.Column<long>(type: "bigint", nullable: true),
                    would_rehire = table.Column<long>(type: "bigint", nullable: true),
                    reply = table.Column<string>(type: "text", nullable: true),
                    reply_by = table.Column<string>(type: "text", nullable: true),
                    reply_at = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_trip_ratings", x => x.trip_id);
                    table.CheckConstraint("ck_trip_ratings_0", "on_time BETWEEN 1 AND 5");
                    table.CheckConstraint("ck_trip_ratings_1", "communication BETWEEN 1 AND 5");
                    table.CheckConstraint("ck_trip_ratings_2", "documentation BETWEEN 1 AND 5");
                    table.ForeignKey(
                        name: "fk_trip_ratings_0",
                        column: x => x.carrier_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trip_ratings_1",
                        column: x => x.client_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trip_ratings_2",
                        column: x => x.trip_id,
                        principalTable: "trips",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "trip_stops",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    trip_id = table.Column<string>(type: "text", nullable: false),
                    seq = table.Column<long>(type: "bigint", nullable: false),
                    site_id = table.Column<string>(type: "text", nullable: false),
                    mode = table.Column<string>(type: "text", nullable: false),
                    tank_id = table.Column<string>(type: "text", nullable: true),
                    requested_ml = table.Column<long>(type: "bigint", nullable: false),
                    delivered_ml = table.Column<long>(type: "bigint", nullable: true),
                    returned_ml = table.Column<long>(type: "bigint", nullable: true),
                    measure_method = table.Column<string>(type: "text", nullable: true),
                    receiver_name = table.Column<string>(type: "text", nullable: true),
                    receiver_phone = table.Column<string>(type: "text", nullable: true),
                    access_notes = table.Column<string>(type: "text", nullable: true),
                    receiver_ack = table.Column<string>(type: "text", nullable: true),
                    receiver_ack_by = table.Column<string>(type: "text", nullable: true),
                    receiver_ack_at = table.Column<string>(type: "text", nullable: true),
                    receiver_note = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "pending"),
                    receipt_token = table.Column<string>(type: "text", nullable: true),
                    arrived_at = table.Column<string>(type: "text", nullable: true),
                    delivered_at = table.Column<string>(type: "text", nullable: true),
                    slot_start = table.Column<string>(type: "text", nullable: true),
                    slot_set_by = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_trip_stops", x => x.id);
                    table.CheckConstraint("ck_trip_stops_0", "mode IN ('tank','direct')");
                    table.CheckConstraint("ck_trip_stops_1", "receiver_ack IN ('confirmed','disputed')");
                    table.CheckConstraint("ck_trip_stops_2", "status IN ('pending','arrived','delivered','confirmed','disputed')");
                    table.ForeignKey(
                        name: "fk_trip_stops_0",
                        column: x => x.tank_id,
                        principalTable: "tanks",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trip_stops_1",
                        column: x => x.site_id,
                        principalTable: "sites",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_trip_stops_2",
                        column: x => x.trip_id,
                        principalTable: "trips",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "maintenance_events",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    plan_id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    asset_id = table.Column<string>(type: "text", nullable: false),
                    meter_value = table.Column<double>(type: "double precision", nullable: true),
                    note = table.Column<string>(type: "text", nullable: true),
                    done_by = table.Column<string>(type: "text", nullable: true),
                    done_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_maintenance_events", x => x.id);
                    table.ForeignKey(
                        name: "fk_maintenance_events_0",
                        column: x => x.plan_id,
                        principalTable: "maintenance_plans",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "nfc_tag_events",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    tag_id = table.Column<string>(type: "text", nullable: true),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    uid = table.Column<string>(type: "text", nullable: true),
                    asset_id = table.Column<string>(type: "text", nullable: true),
                    action = table.Column<string>(type: "text", nullable: false),
                    result = table.Column<string>(type: "text", nullable: true),
                    reason = table.Column<string>(type: "text", nullable: true),
                    by_user = table.Column<string>(type: "text", nullable: true),
                    at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_nfc_tag_events", x => x.id);
                    table.ForeignKey(
                        name: "fk_nfc_tag_events_0",
                        column: x => x.tag_id,
                        principalTable: "nfc_tags",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "fuel_batches",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    trip_stop_id = table.Column<string>(type: "text", nullable: true),
                    site_id = table.Column<string>(type: "text", nullable: false),
                    mode = table.Column<string>(type: "text", nullable: false),
                    product = table.Column<string>(type: "text", nullable: false),
                    quantity_ml = table.Column<long>(type: "bigint", nullable: false),
                    fuel_cost_halalas = table.Column<long>(type: "bigint", nullable: true),
                    transport_cost_halalas = table.Column<long>(type: "bigint", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_fuel_batches", x => x.id);
                    table.CheckConstraint("ck_fuel_batches_0", "mode IN ('tank','direct')");
                    table.ForeignKey(
                        name: "fk_fuel_batches_0",
                        column: x => x.site_id,
                        principalTable: "sites",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_fuel_batches_1",
                        column: x => x.trip_stop_id,
                        principalTable: "trip_stops",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_fuel_batches_2",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "fuel_movements",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    tank_id = table.Column<string>(type: "text", nullable: true),
                    batch_id = table.Column<string>(type: "text", nullable: true),
                    quantity_ml = table.Column<long>(type: "bigint", nullable: false),
                    cost_halalas = table.Column<long>(type: "bigint", nullable: true),
                    ref_type = table.Column<string>(type: "text", nullable: true),
                    ref_id = table.Column<string>(type: "text", nullable: true),
                    related_movement_id = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "approved"),
                    note = table.Column<string>(type: "text", nullable: true),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    approved_by = table.Column<string>(type: "text", nullable: true),
                    effective_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_fuel_movements", x => x.id);
                    table.CheckConstraint("ck_fuel_movements_0", "kind IN ('opening','receipt','issue','transfer_out','transfer_in','return','adjustment','reversal','direct_allocation')");
                    table.CheckConstraint("ck_fuel_movements_1", "status IN ('pending','approved','rejected')");
                    table.CheckConstraint("ck_fuel_movements_2", "(tank_id IS NOT NULL) <> (batch_id IS NOT NULL)");
                    table.ForeignKey(
                        name: "fk_fuel_movements_0",
                        column: x => x.batch_id,
                        principalTable: "fuel_batches",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_fuel_movements_1",
                        column: x => x.tank_id,
                        principalTable: "tanks",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_fuel_movements_2",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "fuelings",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    number = table.Column<string>(type: "text", nullable: false),
                    company_id = table.Column<string>(type: "text", nullable: false),
                    asset_id = table.Column<string>(type: "text", nullable: false),
                    tag_id = table.Column<string>(type: "text", nullable: true),
                    verification = table.Column<string>(type: "text", nullable: false),
                    source_type = table.Column<string>(type: "text", nullable: false),
                    tank_id = table.Column<string>(type: "text", nullable: true),
                    batch_id = table.Column<string>(type: "text", nullable: true),
                    trip_id = table.Column<string>(type: "text", nullable: true),
                    operator_user_id = table.Column<string>(type: "text", nullable: false),
                    quantity_ml = table.Column<long>(type: "bigint", nullable: false),
                    measure_source = table.Column<string>(type: "text", nullable: false, defaultValue: "manual"),
                    meter_type = table.Column<string>(type: "text", nullable: true),
                    meter_value = table.Column<double>(type: "double precision", nullable: true),
                    meter_unit = table.Column<string>(type: "text", nullable: true),
                    meter_photo_file_id = table.Column<string>(type: "text", nullable: true),
                    project_id = table.Column<string>(type: "text", nullable: true),
                    site_id = table.Column<string>(type: "text", nullable: true),
                    cost_center_id = table.Column<string>(type: "text", nullable: true),
                    product = table.Column<string>(type: "text", nullable: false),
                    cost_halalas = table.Column<long>(type: "bigint", nullable: true),
                    status = table.Column<string>(type: "text", nullable: false),
                    exception_flag = table.Column<string>(type: "text", nullable: true),
                    reject_reason = table.Column<string>(type: "text", nullable: true),
                    movement_id = table.Column<string>(type: "text", nullable: true),
                    corrects_fueling_id = table.Column<string>(type: "text", nullable: true),
                    client_op_id = table.Column<string>(type: "text", nullable: false),
                    captured_at = table.Column<string>(type: "text", nullable: true),
                    approved_at = table.Column<string>(type: "text", nullable: true),
                    created_at = table.Column<string>(type: "text", nullable: false, defaultValueSql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
                    dist_trip_id = table.Column<string>(type: "text", nullable: true),
                    receiver_name = table.Column<string>(type: "text", nullable: true),
                    receiver_staff_no = table.Column<string>(type: "text", nullable: true),
                    qr_code_id = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_fuelings", x => x.id);
                    table.CheckConstraint("ck_fuelings_0", "verification IN ('nfc','qr','manual')");
                    table.CheckConstraint("ck_fuelings_1", "source_type IN ('tank','batch')");
                    table.CheckConstraint("ck_fuelings_2", "status IN ('draft','approved','rejected','reversed')");
                    table.ForeignKey(
                        name: "fk_fuelings_0",
                        column: x => x.corrects_fueling_id,
                        principalTable: "fuelings",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_fuelings_1",
                        column: x => x.trip_id,
                        principalTable: "trips",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_fuelings_2",
                        column: x => x.batch_id,
                        principalTable: "fuel_batches",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_fuelings_3",
                        column: x => x.tank_id,
                        principalTable: "tanks",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_fuelings_4",
                        column: x => x.tag_id,
                        principalTable: "nfc_tags",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_fuelings_5",
                        column: x => x.asset_id,
                        principalTable: "assets",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_fuelings_6",
                        column: x => x.company_id,
                        principalTable: "companies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ux_action_links_token_hash",
                table: "action_links",
                column: "token_hash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_activity_company",
                table: "activity_log",
                columns: new[] { "company_id", "at" });

            migrationBuilder.CreateIndex(
                name: "ix_activity_login",
                table: "activity_log",
                columns: new[] { "login_id", "at" });

            migrationBuilder.CreateIndex(
                name: "ix_ai_usage_at",
                table: "ai_usage",
                column: "at");

            migrationBuilder.CreateIndex(
                name: "IX_aramco_authorizations_company_id",
                table: "aramco_authorizations",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_aramco_documents_file_id",
                table: "aramco_documents",
                column: "file_id");

            migrationBuilder.CreateIndex(
                name: "IX_aramco_documents_loading_point_id",
                table: "aramco_documents",
                column: "loading_point_id");

            migrationBuilder.CreateIndex(
                name: "ux_doc_number",
                table: "aramco_documents",
                columns: new[] { "company_id", "doc_number" },
                unique: true,
                filter: "status = 'approved'");

            migrationBuilder.CreateIndex(
                name: "IX_asset_assignments_asset_id",
                table: "asset_assignments",
                column: "asset_id");

            migrationBuilder.CreateIndex(
                name: "ix_abm_asset",
                table: "asset_balance_moves",
                columns: new[] { "asset_id", "created_at" });

            migrationBuilder.CreateIndex(
                name: "IX_asset_balance_moves_company_id",
                table: "asset_balance_moves",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_assets_cost_center_id",
                table: "assets",
                column: "cost_center_id");

            migrationBuilder.CreateIndex(
                name: "IX_assets_project_id",
                table: "assets",
                column: "project_id");

            migrationBuilder.CreateIndex(
                name: "IX_assets_site_id",
                table: "assets",
                column: "site_id");

            migrationBuilder.CreateIndex(
                name: "ux_assets_company_id_code",
                table: "assets",
                columns: new[] { "company_id", "code" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_assignment_history_trip_id",
                table: "assignment_history",
                column: "trip_id");

            migrationBuilder.CreateIndex(
                name: "IX_branches_company_id",
                table: "branches",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_capacity_allocations_project_id",
                table: "capacity_allocations",
                column: "project_id");

            migrationBuilder.CreateIndex(
                name: "ux_capacity_allocations_reservation_id_project_id",
                table: "capacity_allocations",
                columns: new[] { "reservation_id", "project_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_capacity_reservations_carrier_id",
                table: "capacity_reservations",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_capacity_reservations_client_id",
                table: "capacity_reservations",
                column: "client_id");

            migrationBuilder.CreateIndex(
                name: "IX_capacity_reservations_contract_id",
                table: "capacity_reservations",
                column: "contract_id");

            migrationBuilder.CreateIndex(
                name: "ux_capacity_reservations_number",
                table: "capacity_reservations",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_carrier_coverage_carrier_id_kind_ref",
                table: "carrier_coverage",
                columns: new[] { "carrier_id", "kind", "ref" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_carrier_settlements_carrier_id",
                table: "carrier_settlements",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "ux_carrier_settlements_number",
                table: "carrier_settlements",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_carrier_settlements_trip_id",
                table: "carrier_settlements",
                column: "trip_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_chat_messages_thread",
                table: "chat_messages",
                columns: new[] { "thread_id", "id" });

            migrationBuilder.CreateIndex(
                name: "ix_chat_threads_user",
                table: "chat_threads",
                columns: new[] { "user_id", "updated_at" });

            migrationBuilder.CreateIndex(
                name: "IX_client_loading_points_loading_point_id",
                table: "client_loading_points",
                column: "loading_point_id");

            migrationBuilder.CreateIndex(
                name: "IX_company_documents_company_id",
                table: "company_documents",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_contract_rates_contract_id",
                table: "contract_rates",
                column: "contract_id");

            migrationBuilder.CreateIndex(
                name: "IX_contract_rates_loading_point_id",
                table: "contract_rates",
                column: "loading_point_id");

            migrationBuilder.CreateIndex(
                name: "IX_contracts_carrier_id",
                table: "contracts",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_contracts_client_id",
                table: "contracts",
                column: "client_id");

            migrationBuilder.CreateIndex(
                name: "ux_contracts_number",
                table: "contracts",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_cost_centers_company_id_code",
                table: "cost_centers",
                columns: new[] { "company_id", "code" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_credit_branch_caps_branch_id",
                table: "credit_branch_caps",
                column: "branch_id");

            migrationBuilder.CreateIndex(
                name: "ix_cx_am_asset",
                table: "cx_asset_moves",
                columns: new[] { "asset_id", "at" });

            migrationBuilder.CreateIndex(
                name: "ux_cx_asset_moves_no",
                table: "cx_asset_moves",
                column: "no",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_cx_assets_company_id_code",
                table: "cx_assets",
                columns: new[] { "company_id", "code" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_cx_assets_qr_token",
                table: "cx_assets",
                column: "qr_token",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_cx_contract_sends_token",
                table: "cx_contract_sends",
                column: "token",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_cx_contracts_no",
                table: "cx_contracts",
                column: "no",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_cx_files",
                table: "cx_files",
                columns: new[] { "owner_type", "owner_id" });

            migrationBuilder.CreateIndex(
                name: "ux_cx_items_company_id_code",
                table: "cx_items",
                columns: new[] { "company_id", "code" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_cx_items_qr_token",
                table: "cx_items",
                column: "qr_token",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_cx_moves_item",
                table: "cx_moves",
                columns: new[] { "item_id", "at" });

            migrationBuilder.CreateIndex(
                name: "ux_cx_moves_no",
                table: "cx_moves",
                column: "no",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_cx_moves_op_key",
                table: "cx_moves",
                column: "op_key",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_cx_requests_no",
                table: "cx_requests",
                column: "no",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_cx_serials_company_id_item_id_serial",
                table: "cx_serials",
                columns: new[] { "company_id", "item_id", "serial" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_cx_serials_qr_token",
                table: "cx_serials",
                column: "qr_token",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_cx_warehouses_company_id_code",
                table: "cx_warehouses",
                columns: new[] { "company_id", "code" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_dist_trips_bowser_id",
                table: "dist_trips",
                column: "bowser_id");

            migrationBuilder.CreateIndex(
                name: "IX_dist_trips_company_id",
                table: "dist_trips",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_dist_trips_driver_user_id",
                table: "dist_trips",
                column: "driver_user_id");

            migrationBuilder.CreateIndex(
                name: "IX_dist_trips_project_id",
                table: "dist_trips",
                column: "project_id");

            migrationBuilder.CreateIndex(
                name: "IX_dist_trips_source_tank_id",
                table: "dist_trips",
                column: "source_tank_id");

            migrationBuilder.CreateIndex(
                name: "ux_dist_trips_number",
                table: "dist_trips",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_drivers_code",
                table: "drivers",
                columns: new[] { "phone", "activation_code" });

            migrationBuilder.CreateIndex(
                name: "IX_drivers_company_id",
                table: "drivers",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_drivers_user_id",
                table: "drivers",
                column: "user_id");

            migrationBuilder.CreateIndex(
                name: "IX_favorite_carriers_carrier_id",
                table: "favorite_carriers",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_file_access_log_file_id",
                table: "file_access_log",
                column: "file_id");

            migrationBuilder.CreateIndex(
                name: "IX_files_company_id",
                table: "files",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_files_created_by",
                table: "files",
                column: "created_by");

            migrationBuilder.CreateIndex(
                name: "IX_follow_ups_assignee_user_id",
                table: "follow_ups",
                column: "assignee_user_id");

            migrationBuilder.CreateIndex(
                name: "IX_fuel_batches_company_id",
                table: "fuel_batches",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_fuel_batches_site_id",
                table: "fuel_batches",
                column: "site_id");

            migrationBuilder.CreateIndex(
                name: "ux_fuel_batches_trip_stop_id",
                table: "fuel_batches",
                column: "trip_stop_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_fuel_movements_company_id",
                table: "fuel_movements",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "ix_mov_batch",
                table: "fuel_movements",
                columns: new[] { "batch_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ix_mov_tank",
                table: "fuel_movements",
                columns: new[] { "tank_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ix_fuel_asset",
                table: "fuelings",
                columns: new[] { "asset_id", "created_at" });

            migrationBuilder.CreateIndex(
                name: "ix_fuel_company",
                table: "fuelings",
                columns: new[] { "company_id", "created_at" });

            migrationBuilder.CreateIndex(
                name: "IX_fuelings_batch_id",
                table: "fuelings",
                column: "batch_id");

            migrationBuilder.CreateIndex(
                name: "IX_fuelings_corrects_fueling_id",
                table: "fuelings",
                column: "corrects_fueling_id");

            migrationBuilder.CreateIndex(
                name: "ix_fuelings_dist",
                table: "fuelings",
                column: "dist_trip_id");

            migrationBuilder.CreateIndex(
                name: "IX_fuelings_tag_id",
                table: "fuelings",
                column: "tag_id");

            migrationBuilder.CreateIndex(
                name: "IX_fuelings_tank_id",
                table: "fuelings",
                column: "tank_id");

            migrationBuilder.CreateIndex(
                name: "IX_fuelings_trip_id",
                table: "fuelings",
                column: "trip_id");

            migrationBuilder.CreateIndex(
                name: "ux_fuelings_client_op_id",
                table: "fuelings",
                column: "client_op_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_fuelings_number",
                table: "fuelings",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_gvisits",
                table: "geofence_visits",
                columns: new[] { "target_type", "target_id", "entered_at" });

            migrationBuilder.CreateIndex(
                name: "ix_import_jobs",
                table: "import_jobs",
                columns: new[] { "company_id", "created_at" });

            migrationBuilder.CreateIndex(
                name: "IX_invitations_company_id",
                table: "invitations",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "ux_invitations_token",
                table: "invitations",
                column: "token",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_invoices_carrier_id",
                table: "invoices",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_invoices_client_id",
                table: "invoices",
                column: "client_id");

            migrationBuilder.CreateIndex(
                name: "IX_invoices_order_id",
                table: "invoices",
                column: "order_id");

            migrationBuilder.CreateIndex(
                name: "ux_invoices_number",
                table: "invoices",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_invoices_trip_id",
                table: "invoices",
                column: "trip_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_loading_points_code",
                table: "loading_points",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_login_attempts_at",
                table: "login_attempts",
                column: "at");

            migrationBuilder.CreateIndex(
                name: "ix_login_sessions_company",
                table: "login_sessions",
                columns: new[] { "company_id", "started_at" });

            migrationBuilder.CreateIndex(
                name: "ix_login_sessions_user",
                table: "login_sessions",
                columns: new[] { "user_id", "started_at" });

            migrationBuilder.CreateIndex(
                name: "IX_maintenance_events_plan_id",
                table: "maintenance_events",
                column: "plan_id");

            migrationBuilder.CreateIndex(
                name: "IX_maintenance_plans_asset_id",
                table: "maintenance_plans",
                column: "asset_id");

            migrationBuilder.CreateIndex(
                name: "IX_maintenance_plans_company_id",
                table: "maintenance_plans",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_memberships_company_id",
                table: "memberships",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "ux_memberships_user_id_company_id_role",
                table: "memberships",
                columns: new[] { "user_id", "company_id", "role" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_messages_status",
                table: "messages",
                columns: new[] { "status", "not_before" });

            migrationBuilder.CreateIndex(
                name: "ux_messages_source_key",
                table: "messages",
                column: "source_key",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_nfc_tag_events_tag_id",
                table: "nfc_tag_events",
                column: "tag_id");

            migrationBuilder.CreateIndex(
                name: "IX_nfc_tags_company_id",
                table: "nfc_tags",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "ux_nfc_tags_uid",
                table: "nfc_tags",
                column: "uid",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_one_active_tag_per_asset",
                table: "nfc_tags",
                column: "asset_id",
                unique: true,
                filter: "status = 'active'");

            migrationBuilder.CreateIndex(
                name: "ux_notifications_source_key",
                table: "notifications",
                column: "source_key",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_offer_counters_carrier_id",
                table: "offer_counters",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_offer_counters_order_id",
                table: "offer_counters",
                column: "order_id");

            migrationBuilder.CreateIndex(
                name: "ix_ops_files_owner",
                table: "ops_files",
                columns: new[] { "owner_type", "owner_id" });

            migrationBuilder.CreateIndex(
                name: "ux_ops_handovers_no",
                table: "ops_handovers",
                column: "no",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_ops_holds_target",
                table: "ops_holds",
                columns: new[] { "target_type", "target_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ux_ops_holds_no",
                table: "ops_holds",
                column: "no",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_ops_requests_no",
                table: "ops_requests",
                column: "no",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_offers_carrier",
                table: "order_offers",
                columns: new[] { "carrier_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ux_order_offers_order_id_carrier_id",
                table: "order_offers",
                columns: new[] { "order_id", "carrier_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_orders_aramco_document_id",
                table: "orders",
                column: "aramco_document_id");

            migrationBuilder.CreateIndex(
                name: "IX_orders_carrier_id",
                table: "orders",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_orders_company_id",
                table: "orders",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_orders_loading_point_id",
                table: "orders",
                column: "loading_point_id");

            migrationBuilder.CreateIndex(
                name: "IX_orders_project_id",
                table: "orders",
                column: "project_id");

            migrationBuilder.CreateIndex(
                name: "ux_orders_idempotency_key",
                table: "orders",
                column: "idempotency_key",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_orders_number",
                table: "orders",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_package_allocations_project_id",
                table: "package_allocations",
                column: "project_id");

            migrationBuilder.CreateIndex(
                name: "ux_package_allocations_package_id_project_id",
                table: "package_allocations",
                columns: new[] { "package_id", "project_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_package_ledger_trip_id",
                table: "package_ledger",
                column: "trip_id");

            migrationBuilder.CreateIndex(
                name: "ux_package_ledger_package_id_trip_id_kind",
                table: "package_ledger",
                columns: new[] { "package_id", "trip_id", "kind" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_phone_consents_no",
                table: "phone_consents",
                column: "no",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_phone_consents_token",
                table: "phone_consents",
                column: "token",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_po_allocations_project_id",
                table: "po_allocations",
                column: "project_id");

            migrationBuilder.CreateIndex(
                name: "IX_preferred_carriers_carrier_id",
                table: "preferred_carriers",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_preferred_carriers_project_id",
                table: "preferred_carriers",
                column: "project_id");

            migrationBuilder.CreateIndex(
                name: "IX_projects_branch_id",
                table: "projects",
                column: "branch_id");

            migrationBuilder.CreateIndex(
                name: "IX_projects_cost_center_id",
                table: "projects",
                column: "cost_center_id");

            migrationBuilder.CreateIndex(
                name: "ux_projects_company_id_code",
                table: "projects",
                columns: new[] { "company_id", "code" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_promo_codes_code",
                table: "promo_codes",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_purchase_orders_company_id",
                table: "purchase_orders",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "ux_purchase_orders_number",
                table: "purchase_orders",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_qr_codes_company_id",
                table: "qr_codes",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "ix_qr_ref",
                table: "qr_codes",
                columns: new[] { "kind", "ref_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ux_qr_codes_token",
                table: "qr_codes",
                column: "token",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_quote_requests_carrier_id",
                table: "quote_requests",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_quote_requests_client_id",
                table: "quote_requests",
                column: "client_id");

            migrationBuilder.CreateIndex(
                name: "IX_quote_requests_loading_point_id",
                table: "quote_requests",
                column: "loading_point_id");

            migrationBuilder.CreateIndex(
                name: "IX_quote_requests_site_id",
                table: "quote_requests",
                column: "site_id");

            migrationBuilder.CreateIndex(
                name: "ux_quote_requests_number",
                table: "quote_requests",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_recurring_orders_carrier_id",
                table: "recurring_orders",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_recurring_orders_company_id",
                table: "recurring_orders",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_recurring_orders_loading_point_id",
                table: "recurring_orders",
                column: "loading_point_id");

            migrationBuilder.CreateIndex(
                name: "IX_recurring_orders_site_id",
                table: "recurring_orders",
                column: "site_id");

            migrationBuilder.CreateIndex(
                name: "IX_recurring_orders_tank_id",
                table: "recurring_orders",
                column: "tank_id");

            migrationBuilder.CreateIndex(
                name: "ux_referral_uses_invoice_id",
                table: "referral_uses",
                column: "invoice_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_referral_visits_code_visitor",
                table: "referral_visits",
                columns: new[] { "code", "visitor" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_referrals_invitee_company_id",
                table: "referrals",
                column: "invitee_company_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_route_prices_carrier_id",
                table: "route_prices",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_route_prices_loading_point_id",
                table: "route_prices",
                column: "loading_point_id");

            migrationBuilder.CreateIndex(
                name: "ix_server_errors_at",
                table: "server_errors",
                column: "at");

            migrationBuilder.CreateIndex(
                name: "IX_sessions_membership_id",
                table: "sessions",
                column: "membership_id");

            migrationBuilder.CreateIndex(
                name: "IX_sessions_user_id",
                table: "sessions",
                column: "user_id");

            migrationBuilder.CreateIndex(
                name: "IX_sites_company_id",
                table: "sites",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "IX_sites_project_id",
                table: "sites",
                column: "project_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_counts_tank_id",
                table: "stock_counts",
                column: "tank_id");

            migrationBuilder.CreateIndex(
                name: "IX_supply_offers_carrier_id",
                table: "supply_offers",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_supply_offers_client_id",
                table: "supply_offers",
                column: "client_id");

            migrationBuilder.CreateIndex(
                name: "IX_supply_offers_order_id",
                table: "supply_offers",
                column: "order_id");

            migrationBuilder.CreateIndex(
                name: "IX_supply_offers_supplier_id",
                table: "supply_offers",
                column: "supplier_id");

            migrationBuilder.CreateIndex(
                name: "ux_supply_offers_number",
                table: "supply_offers",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_support_access_user",
                table: "support_access",
                columns: new[] { "user_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ix_support_events",
                table: "support_events",
                columns: new[] { "support_id", "at" });

            migrationBuilder.CreateIndex(
                name: "ix_support_company",
                table: "support_sessions",
                columns: new[] { "company_id", "started_at" });

            migrationBuilder.CreateIndex(
                name: "ix_tickets_status",
                table: "support_tickets",
                columns: new[] { "status", "created_at" });

            migrationBuilder.CreateIndex(
                name: "ux_support_tickets_no",
                table: "support_tickets",
                column: "no",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_tanks_site_id",
                table: "tanks",
                column: "site_id");

            migrationBuilder.CreateIndex(
                name: "ux_tanks_company_id_code",
                table: "tanks",
                columns: new[] { "company_id", "code" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_talerts",
                table: "tracking_alerts",
                columns: new[] { "company_id", "at" });

            migrationBuilder.CreateIndex(
                name: "ux_tracking_devices_provider_serial",
                table: "tracking_devices",
                columns: new[] { "provider", "serial" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_tlinks_device",
                table: "tracking_links",
                columns: new[] { "device_id", "linked_from" });

            migrationBuilder.CreateIndex(
                name: "ix_tlinks_target",
                table: "tracking_links",
                columns: new[] { "target_type", "target_id" });

            migrationBuilder.CreateIndex(
                name: "ix_tpoints_target",
                table: "tracking_points",
                columns: new[] { "target_type", "target_id", "measured_at" });

            migrationBuilder.CreateIndex(
                name: "ux_tracking_points_device_id_measured_at",
                table: "tracking_points",
                columns: new[] { "device_id", "measured_at" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_trip_events_trip_id",
                table: "trip_events",
                column: "trip_id");

            migrationBuilder.CreateIndex(
                name: "ux_trip_events_client_op_id",
                table: "trip_events",
                column: "client_op_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_trip_packages_carrier_id",
                table: "trip_packages",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_trip_packages_client_id",
                table: "trip_packages",
                column: "client_id");

            migrationBuilder.CreateIndex(
                name: "IX_trip_packages_contract_id",
                table: "trip_packages",
                column: "contract_id");

            migrationBuilder.CreateIndex(
                name: "IX_trip_packages_loading_point_id",
                table: "trip_packages",
                column: "loading_point_id");

            migrationBuilder.CreateIndex(
                name: "ux_trip_packages_number",
                table: "trip_packages",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_trip_photos_file_id",
                table: "trip_photos",
                column: "file_id");

            migrationBuilder.CreateIndex(
                name: "IX_trip_photos_trip_id",
                table: "trip_photos",
                column: "trip_id");

            migrationBuilder.CreateIndex(
                name: "ux_trip_photos_client_op_id",
                table: "trip_photos",
                column: "client_op_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_trip_ratings_carrier_id",
                table: "trip_ratings",
                column: "carrier_id");

            migrationBuilder.CreateIndex(
                name: "IX_trip_ratings_client_id",
                table: "trip_ratings",
                column: "client_id");

            migrationBuilder.CreateIndex(
                name: "IX_trip_stops_site_id",
                table: "trip_stops",
                column: "site_id");

            migrationBuilder.CreateIndex(
                name: "IX_trip_stops_tank_id",
                table: "trip_stops",
                column: "tank_id");

            migrationBuilder.CreateIndex(
                name: "IX_trip_stops_trip_id",
                table: "trip_stops",
                column: "trip_id");

            migrationBuilder.CreateIndex(
                name: "ux_trip_stops_receipt_token",
                table: "trip_stops",
                column: "receipt_token",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_trips_carrier",
                table: "trips",
                columns: new[] { "carrier_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ix_trips_company",
                table: "trips",
                columns: new[] { "company_id", "status" });

            migrationBuilder.CreateIndex(
                name: "IX_trips_driver_id",
                table: "trips",
                column: "driver_id");

            migrationBuilder.CreateIndex(
                name: "IX_trips_order_id",
                table: "trips",
                column: "order_id");

            migrationBuilder.CreateIndex(
                name: "ix_trips_vehicle",
                table: "trips",
                columns: new[] { "vehicle_id", "planned_start" });

            migrationBuilder.CreateIndex(
                name: "ux_trips_number",
                table: "trips",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_users_email",
                table: "users",
                column: "email",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_vehicles_company_id_plate",
                table: "vehicles",
                columns: new[] { "company_id", "plate" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_wallet_company",
                table: "wallet_ledger",
                columns: new[] { "company_id", "branch_id" });

            migrationBuilder.CreateIndex(
                name: "IX_wallet_topups_company_id",
                table: "wallet_topups",
                column: "company_id");

            migrationBuilder.CreateIndex(
                name: "ux_wallet_topups_number",
                table: "wallet_topups",
                column: "number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_work_orders_no",
                table: "work_orders",
                column: "no",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "action_links");

            migrationBuilder.DropTable(
                name: "activation_reminders");

            migrationBuilder.DropTable(
                name: "activity_log");

            migrationBuilder.DropTable(
                name: "ai_usage");

            migrationBuilder.DropTable(
                name: "aramco_authorizations");

            migrationBuilder.DropTable(
                name: "asset_assignments");

            migrationBuilder.DropTable(
                name: "asset_balance_moves");

            migrationBuilder.DropTable(
                name: "assignment_history");

            migrationBuilder.DropTable(
                name: "audit_log");

            migrationBuilder.DropTable(
                name: "authorization_attempts");

            migrationBuilder.DropTable(
                name: "balance_pools");

            migrationBuilder.DropTable(
                name: "capacity_allocations");

            migrationBuilder.DropTable(
                name: "carrier_coverage");

            migrationBuilder.DropTable(
                name: "carrier_settlements");

            migrationBuilder.DropTable(
                name: "chat_messages");

            migrationBuilder.DropTable(
                name: "chat_threads");

            migrationBuilder.DropTable(
                name: "client_loading_points");

            migrationBuilder.DropTable(
                name: "company_documents");

            migrationBuilder.DropTable(
                name: "contract_rates");

            migrationBuilder.DropTable(
                name: "counters");

            migrationBuilder.DropTable(
                name: "credit_accounts");

            migrationBuilder.DropTable(
                name: "credit_branch_caps");

            migrationBuilder.DropTable(
                name: "cx_asset_moves");

            migrationBuilder.DropTable(
                name: "cx_assets");

            migrationBuilder.DropTable(
                name: "cx_contract_sends");

            migrationBuilder.DropTable(
                name: "cx_contract_versions");

            migrationBuilder.DropTable(
                name: "cx_contracts");

            migrationBuilder.DropTable(
                name: "cx_decisions");

            migrationBuilder.DropTable(
                name: "cx_delegations");

            migrationBuilder.DropTable(
                name: "cx_events");

            migrationBuilder.DropTable(
                name: "cx_files");

            migrationBuilder.DropTable(
                name: "cx_flows");

            migrationBuilder.DropTable(
                name: "cx_grants");

            migrationBuilder.DropTable(
                name: "cx_items");

            migrationBuilder.DropTable(
                name: "cx_moves");

            migrationBuilder.DropTable(
                name: "cx_people");

            migrationBuilder.DropTable(
                name: "cx_request_lines");

            migrationBuilder.DropTable(
                name: "cx_requests");

            migrationBuilder.DropTable(
                name: "cx_serials");

            migrationBuilder.DropTable(
                name: "cx_settings");

            migrationBuilder.DropTable(
                name: "cx_stock");

            migrationBuilder.DropTable(
                name: "cx_warehouses");

            migrationBuilder.DropTable(
                name: "dist_trips");

            migrationBuilder.DropTable(
                name: "exceptions");

            migrationBuilder.DropTable(
                name: "favorite_carriers");

            migrationBuilder.DropTable(
                name: "file_access_log");

            migrationBuilder.DropTable(
                name: "follow_ups");

            migrationBuilder.DropTable(
                name: "fuel_movements");

            migrationBuilder.DropTable(
                name: "fuelings");

            migrationBuilder.DropTable(
                name: "geofence_visits");

            migrationBuilder.DropTable(
                name: "geofences");

            migrationBuilder.DropTable(
                name: "help_articles");

            migrationBuilder.DropTable(
                name: "idempotency_keys");

            migrationBuilder.DropTable(
                name: "import_jobs");

            migrationBuilder.DropTable(
                name: "integrations");

            migrationBuilder.DropTable(
                name: "invitations");

            migrationBuilder.DropTable(
                name: "invoices");

            migrationBuilder.DropTable(
                name: "job_runs");

            migrationBuilder.DropTable(
                name: "login_attempts");

            migrationBuilder.DropTable(
                name: "login_challenges");

            migrationBuilder.DropTable(
                name: "login_sessions");

            migrationBuilder.DropTable(
                name: "maintenance_events");

            migrationBuilder.DropTable(
                name: "messages");

            migrationBuilder.DropTable(
                name: "nfc_tag_events");

            migrationBuilder.DropTable(
                name: "notifications");

            migrationBuilder.DropTable(
                name: "notify_prefs");

            migrationBuilder.DropTable(
                name: "offer_counters");

            migrationBuilder.DropTable(
                name: "ops_files");

            migrationBuilder.DropTable(
                name: "ops_grants");

            migrationBuilder.DropTable(
                name: "ops_handovers");

            migrationBuilder.DropTable(
                name: "ops_holds");

            migrationBuilder.DropTable(
                name: "ops_reasons");

            migrationBuilder.DropTable(
                name: "ops_requests");

            migrationBuilder.DropTable(
                name: "ops_settings");

            migrationBuilder.DropTable(
                name: "order_offers");

            migrationBuilder.DropTable(
                name: "package_allocations");

            migrationBuilder.DropTable(
                name: "package_ledger");

            migrationBuilder.DropTable(
                name: "phone_consents");

            migrationBuilder.DropTable(
                name: "platform_bank_accounts");

            migrationBuilder.DropTable(
                name: "platform_flags");

            migrationBuilder.DropTable(
                name: "po_allocations");

            migrationBuilder.DropTable(
                name: "preferred_carriers");

            migrationBuilder.DropTable(
                name: "promo_codes");

            migrationBuilder.DropTable(
                name: "promo_redemptions");

            migrationBuilder.DropTable(
                name: "qr_codes");

            migrationBuilder.DropTable(
                name: "queue_claims");

            migrationBuilder.DropTable(
                name: "quote_requests");

            migrationBuilder.DropTable(
                name: "recurring_orders");

            migrationBuilder.DropTable(
                name: "referral_uses");

            migrationBuilder.DropTable(
                name: "referral_visits");

            migrationBuilder.DropTable(
                name: "referrals");

            migrationBuilder.DropTable(
                name: "route_prices");

            migrationBuilder.DropTable(
                name: "server_errors");

            migrationBuilder.DropTable(
                name: "sessions");

            migrationBuilder.DropTable(
                name: "stock_counts");

            migrationBuilder.DropTable(
                name: "supply_offers");

            migrationBuilder.DropTable(
                name: "support_access");

            migrationBuilder.DropTable(
                name: "support_events");

            migrationBuilder.DropTable(
                name: "support_sessions");

            migrationBuilder.DropTable(
                name: "support_tickets");

            migrationBuilder.DropTable(
                name: "ticket_ai");

            migrationBuilder.DropTable(
                name: "tracking_alert_rules");

            migrationBuilder.DropTable(
                name: "tracking_alerts");

            migrationBuilder.DropTable(
                name: "tracking_devices");

            migrationBuilder.DropTable(
                name: "tracking_links");

            migrationBuilder.DropTable(
                name: "tracking_points");

            migrationBuilder.DropTable(
                name: "tracking_providers");

            migrationBuilder.DropTable(
                name: "tracking_requests");

            migrationBuilder.DropTable(
                name: "trip_events");

            migrationBuilder.DropTable(
                name: "trip_photos");

            migrationBuilder.DropTable(
                name: "trip_ratings");

            migrationBuilder.DropTable(
                name: "user_2fa");

            migrationBuilder.DropTable(
                name: "wallet_ledger");

            migrationBuilder.DropTable(
                name: "wallet_topups");

            migrationBuilder.DropTable(
                name: "work_orders");

            migrationBuilder.DropTable(
                name: "capacity_reservations");

            migrationBuilder.DropTable(
                name: "fuel_batches");

            migrationBuilder.DropTable(
                name: "maintenance_plans");

            migrationBuilder.DropTable(
                name: "nfc_tags");

            migrationBuilder.DropTable(
                name: "trip_packages");

            migrationBuilder.DropTable(
                name: "purchase_orders");

            migrationBuilder.DropTable(
                name: "memberships");

            migrationBuilder.DropTable(
                name: "trip_stops");

            migrationBuilder.DropTable(
                name: "assets");

            migrationBuilder.DropTable(
                name: "contracts");

            migrationBuilder.DropTable(
                name: "tanks");

            migrationBuilder.DropTable(
                name: "trips");

            migrationBuilder.DropTable(
                name: "sites");

            migrationBuilder.DropTable(
                name: "drivers");

            migrationBuilder.DropTable(
                name: "vehicles");

            migrationBuilder.DropTable(
                name: "orders");

            migrationBuilder.DropTable(
                name: "aramco_documents");

            migrationBuilder.DropTable(
                name: "projects");

            migrationBuilder.DropTable(
                name: "loading_points");

            migrationBuilder.DropTable(
                name: "files");

            migrationBuilder.DropTable(
                name: "cost_centers");

            migrationBuilder.DropTable(
                name: "branches");

            migrationBuilder.DropTable(
                name: "users");

            migrationBuilder.DropTable(
                name: "companies");
        }
    }
}
