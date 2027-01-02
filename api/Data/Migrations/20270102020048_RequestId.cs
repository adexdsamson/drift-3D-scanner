using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Drift.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class RequestId : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "AuthorId",
                table: "Replies",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "RequestId",
                table: "Replies",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "RequestId",
                table: "Comments",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Replies_AuthorId_RequestId",
                table: "Replies",
                columns: new[] { "AuthorId", "RequestId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Comments_RoomId_AuthorId_RequestId",
                table: "Comments",
                columns: new[] { "RoomId", "AuthorId", "RequestId" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_Replies_Guests_AuthorId",
                table: "Replies",
                column: "AuthorId",
                principalTable: "Guests",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Replies_Guests_AuthorId",
                table: "Replies");

            migrationBuilder.DropIndex(
                name: "IX_Replies_AuthorId_RequestId",
                table: "Replies");

            migrationBuilder.DropIndex(
                name: "IX_Comments_RoomId_AuthorId_RequestId",
                table: "Comments");

            migrationBuilder.DropColumn(
                name: "AuthorId",
                table: "Replies");

            migrationBuilder.DropColumn(
                name: "RequestId",
                table: "Replies");

            migrationBuilder.DropColumn(
                name: "RequestId",
                table: "Comments");
        }
    }
}
