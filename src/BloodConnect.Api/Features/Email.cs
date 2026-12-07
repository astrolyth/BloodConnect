using System.Net;
using System.Net.Mail;
using Microsoft.Extensions.Options;

namespace BloodConnect.Api.Features;

public sealed class EmailOptions
{
    /// <summary>When true, donors are hidden from search and matching until they confirm their email (stops fake sign-ups).</summary>
    public bool RequireConfirmed { get; set; } = true;
    public string From { get; set; } = "";
    public SmtpOptions Smtp { get; set; } = new();

    public sealed class SmtpOptions
    {
        public string Host { get; set; } = "";
        public int Port { get; set; } = 587;
        public string User { get; set; } = "";
        public string Password { get; set; } = "";
        public bool EnableSsl { get; set; } = true;
    }
}

public interface IMailer
{
    Task SendAsync(string to, string subject, string body, CancellationToken ct = default);
}

/// <summary>Any SMTP relay: Azure Communication Services, Outlook, Gmail (app password), etc.</summary>
public sealed class SmtpMailer(IOptions<EmailOptions> options) : IMailer
{
    public async Task SendAsync(string to, string subject, string body, CancellationToken ct = default)
    {
        var o = options.Value;
        using var client = new SmtpClient(o.Smtp.Host, o.Smtp.Port) { EnableSsl = o.Smtp.EnableSsl };
        if (o.Smtp.User.Length > 0) client.Credentials = new NetworkCredential(o.Smtp.User, o.Smtp.Password);
        using var message = new MailMessage(o.From, to, subject, body);
        await client.SendMailAsync(message, ct);
    }
}

/// <summary>Used when no SMTP host is configured. Prints the email in Development; elsewhere logs only that nothing was sent.</summary>
public sealed class LogMailer(IHostEnvironment env, ILogger<LogMailer> log) : IMailer
{
    public Task SendAsync(string to, string subject, string body, CancellationToken ct = default)
    {
        // Bodies hold sign-in tokens, so they never reach production logs.
        if (env.IsDevelopment()) log.LogWarning("Email (not sent, no SMTP configured) to {To}: {Subject}\n{Body}", to, subject, body);
        else log.LogWarning("Email to {To} not sent: configure Email:Smtp:Host", to);
        return Task.CompletedTask;
    }
}

public static class Links
{
    /// <summary>
    /// Public origin for links in emails. App:BaseUrl outside Development, never the request's Host header,
    /// which a client controls and could point a password-reset link at their own site.
    /// </summary>
    public static string Base(HttpContext ctx)
    {
        var configured = ctx.RequestServices.GetRequiredService<IConfiguration>()["App:BaseUrl"];
        if (!string.IsNullOrWhiteSpace(configured)) return configured.TrimEnd('/');
        var env = ctx.RequestServices.GetRequiredService<IHostEnvironment>();
        if (env.IsDevelopment() || env.IsEnvironment("Testing")) return $"{ctx.Request.Scheme}://{ctx.Request.Host}";
        throw new InvalidOperationException("Set App:BaseUrl to the site's public address so emails can link back to it.");
    }
}
