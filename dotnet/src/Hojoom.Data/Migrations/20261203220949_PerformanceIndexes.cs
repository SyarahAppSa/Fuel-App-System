using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Hojoom.Data.Migrations
{
    /// <inheritdoc />
    public partial class PerformanceIndexes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "ix_fuel_dash",
                table: "fuelings",
                columns: new[] { "company_id", "created_at", "status", "quantity_ml", "cost_halalas", "asset_id", "project_id" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_fuel_dash",
                table: "fuelings");
        }
    }
}
