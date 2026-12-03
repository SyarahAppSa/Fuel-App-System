using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Hojoom.Data.Migrations
{
    /// <inheritdoc />
    public partial class SecurityParity : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "mfa",
                table: "sessions",
                type: "bigint",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_mov_tank_recv",
                table: "fuel_movements",
                columns: new[] { "tank_id", "effective_at" },
                filter: "status = 'approved' AND quantity_ml > 0 AND kind IN ('receipt','opening','transfer_in')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_mov_tank_recv",
                table: "fuel_movements");

            migrationBuilder.DropColumn(
                name: "mfa",
                table: "sessions");
        }
    }
}
