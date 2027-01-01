using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Drift.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AuditCommentNumber : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CommentNumber",
                table: "AuditEntries",
                type: "integer",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CommentNumber",
                table: "AuditEntries");
        }
    }
}
