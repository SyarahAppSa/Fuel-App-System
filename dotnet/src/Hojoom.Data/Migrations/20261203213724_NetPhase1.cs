using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Hojoom.Data.Migrations
{
    /// <inheritdoc />
    public partial class NetPhase1 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "fanout_pending",
                table: "notifications",
                type: "bigint",
                nullable: false,
                defaultValue: 0L);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "fanout_pending",
                table: "notifications");
        }
    }
}
