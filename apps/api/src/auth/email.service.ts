import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class EmailService {
  constructor(private readonly config: ConfigService) {}

  async sendEmailVerification(to: string, verificationUrl: string) {
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    if (!apiKey) throw new InternalServerErrorException('Email delivery is not configured');
    const from = this.config.get<string>('EMAIL_FROM', 'Orpheo <onboarding@resend.dev>');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: [to], subject: 'Verify your Orpheo email',
        html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#202525"><h2>Verify your email</h2><p>Confirm this email address to continue your Orpheo artist application.</p><p><a href="${verificationUrl}">Verify email address</a></p><p>This link expires in 24 hours and can only be used once. If you did not apply, you can ignore this email.</p></div>`,
        text: `Verify your Orpheo email: ${verificationUrl}\nThis link expires in 24 hours and can only be used once. If you did not apply, ignore this email.`,
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Resend rejected email (${response.status}): ${detail.slice(0, 300)}`);
    }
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
