using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Drift.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class RoomCreator : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CreatorHash",
                table: "Rooms",
                type: "text",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CreatorHash",
                table: "Rooms");
        }
    }
}
