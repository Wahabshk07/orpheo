import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class EmailService {
  constructor(private readonly config: ConfigService) {}

  async sendArtistEmailVerification(to: string, verificationUrl: string) {
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    if (!apiKey) throw new InternalServerErrorException('Email delivery is not configured');
    const from = this.config.get<string>('EMAIL_FROM', 'Orpheo <onboarding@resend.dev>');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: [to], subject: 'Verify your email for Orpheo Artist Portal',
        html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#202525"><h2>Verify your email</h2><p>Confirm that you own this email address to submit your artist application for review.</p><p><a href="${verificationUrl}" style="display:inline-block;padding:12px 18px;background:#ff7447;color:#160d09;text-decoration:none;border-radius:8px">Verify email</a></p><p>This one-time link expires in 30 minutes. If you did not request it, you can ignore this email.</p></div>`,
        text: `Verify your Orpheo Artist Portal email: ${verificationUrl}\\nThis one-time link expires in 30 minutes. If you did not request it, ignore this email.`,
      }),
    });
    if (!response.ok) throw new Error(`Resend rejected verification email (${response.status})`);
  }

  async sendPasswordReset(to: string, resetUrl: string) {
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    if (!apiKey) throw new InternalServerErrorException('Email delivery is not configured');
    const from = this.config.get<string>('EMAIL_FROM', 'Orpheo <onboarding@resend.dev>');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: [to], subject: 'Reset your Orpheo password',
        html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#202525"><h2>Reset your password</h2><p>We received a request to reset your Orpheo password.</p><p><a href="${resetUrl}" style="display:inline-block;padding:12px 18px;background:#ff7447;color:#160d09;text-decoration:none;border-radius:8px">Reset password</a></p><p>This link expires in 30 minutes and can only be used once. If you did not request this, you can ignore this email.</p></div>`,
        text: `Reset your Orpheo password: ${resetUrl}\nThis link expires in 30 minutes and can only be used once. If you did not request this, ignore this email.`,
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Resend rejected email (${response.status}): ${detail.slice(0, 300)}`);
    }
  }
}
