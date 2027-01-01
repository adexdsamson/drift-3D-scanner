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
            comment.Property(c => c.Text).HasMaxLength(CommentEntity.MaxTextLength);
            comment.HasOne<Room>().WithMany().HasForeignKey(c => c.RoomId);
            // A guest who wrote a comment cannot be deleted alone, only with the whole room.
            comment.HasOne<Guest>().WithMany().HasForeignKey(c => c.AuthorId).OnDelete(DeleteBehavior.NoAction);
            comment.HasMany(c => c.Replies).WithOne().HasForeignKey(r => r.CommentId);
        });

        model.Entity<ReplyEntity>().Property(r => r.Text).HasMaxLength(CommentEntity.MaxTextLength);

        model.Entity<AuditEntry>().HasOne<Room>().WithMany().HasForeignKey(a => a.RoomId);
    }
}
