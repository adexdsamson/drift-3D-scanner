using Microsoft.EntityFrameworkCore;

namespace Drift.Api.Data;

/// <summary>The database. Each DbSet is a table.</summary>
public class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<Room> Rooms => Set<Room>();
    public DbSet<Invite> Invites => Set<Invite>();
    public DbSet<Guest> Guests => Set<Guest>();
    public DbSet<CommentEntity> Comments => Set<CommentEntity>();
    public DbSet<ReplyEntity> Replies => Set<ReplyEntity>();
    public DbSet<AuditEntry> AuditEntries => Set<AuditEntry>();

    // The rules the database itself enforces. After a change here or in Entities.cs, add a migration.
    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<Invite>(invite =>
        {
            invite.HasKey(i => i.CodeHash);
            invite.HasOne<Room>().WithMany().HasForeignKey(i => i.RoomId);
        });

        model.Entity<Guest>(guest =>
        {
            guest.HasIndex(g => g.KeyHash).IsUnique();
            guest.HasOne<Room>().WithMany().HasForeignKey(g => g.RoomId);
        });

        model.Entity<CommentEntity>(comment =>
        {
            comment.HasIndex(c => new { c.RoomId, c.Number }).IsUnique();
            // One post is one comment, also when it is sent again. PostgreSQL does not compare nulls here.
            comment.HasIndex(c => new { c.RoomId, c.AuthorId, c.RequestId }).IsUnique();
            comment.Property(c => c.Text).HasMaxLength(CommentEntity.MaxTextLength);
            comment.HasOne<Room>().WithMany().HasForeignKey(c => c.RoomId);
            // A guest who wrote a comment cannot be deleted alone, only with the whole room.
            comment.HasOne<Guest>().WithMany().HasForeignKey(c => c.AuthorId).OnDelete(DeleteBehavior.NoAction);
            comment.HasMany(c => c.Replies).WithOne().HasForeignKey(r => r.CommentId);
        });

        model.Entity<ReplyEntity>(reply =>
        {
            // As for a comment. A guest is in one room only, so the author stands for the room too.
            reply.HasIndex(r => new { r.AuthorId, r.RequestId }).IsUnique();
            reply.Property(r => r.Text).HasMaxLength(CommentEntity.MaxTextLength);
            // Not NoAction as for a comment: PostgreSQL deletes a room's guests before the replies, and
            // would refuse. Cascade does both.
            reply.HasOne<Guest>().WithMany().HasForeignKey(r => r.AuthorId).OnDelete(DeleteBehavior.Cascade);
        });

        model.Entity<AuditEntry>(entry =>
        {
            entry.Property(a => a.Sequence).UseIdentityAlwaysColumn();
            entry.HasOne<Room>().WithMany().HasForeignKey(a => a.RoomId);
        });
    }
}
