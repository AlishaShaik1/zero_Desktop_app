import * as nodemailer from 'nodemailer';

/**
 * Send Email Tool (isDestructive: true)
 * Attempts to send an email using nodemailer with OAuth2 (Gmail strategy implemented,
 * Microsoft Graph is analogous if credentials differ).
 * Requires explicit environment credentials to run.
 */

export const sendEmailTool = {
    name: 'send_email',
    description: 'Sends an email using OAuth2 credentials. Destructive action, always requires approval.',
    isDestructive: true,
    argsSchema: {
        type: 'object',
        properties: {
            to: {
                type: 'array',
                items: { type: 'string' },
                description: 'List of email addresses.'
            },
            subject: {
                type: 'string',
                description: 'Subject line of the email.'
            },
            body: {
                type: 'string',
                description: 'Body of the email.'
            },
            draftId: {
                type: 'string',
                description: 'Optional draft ID if previously drafted.'
            }
        },
        required: ['to', 'subject', 'body']
    },
    execute: async (args: Record<string, unknown>) => {
        const { to, subject, body } = args as { to: string[], subject: string, body: string };

        // Pull from env, never hardcode or load from disk in the tool
        const user = process.env.ZERO_EMAIL_ADDRESS;
        const clientId = process.env.ZERO_EMAIL_CLIENT_ID;
        const clientSecret = process.env.ZERO_EMAIL_CLIENT_SECRET;
        const refreshToken = process.env.ZERO_EMAIL_REFRESH_TOKEN;

        if (!user || !clientId || !clientSecret || !refreshToken) {
            return {
                success: false,
                error: 'Missing email OAuth2 credentials. Ensure ZERO_EMAIL_ADDRESS, ZERO_EMAIL_CLIENT_ID, ZERO_EMAIL_CLIENT_SECRET, and ZERO_EMAIL_REFRESH_TOKEN are set in the environment.'
            };
        }

        try {
            const transporter = nodemailer.createTransport({
                service: 'gmail',
                auth: {
                    type: 'OAuth2',
                    user,
                    clientId,
                    clientSecret,
                    refreshToken
                }
            });

            const info = await transporter.sendMail({
                from: user,
                to: to.join(', '),
                subject,
                text: body
            });

            return {
                success: true,
                data: { messageId: info.messageId, status: 'sent', recipients: to }
            };
        } catch (error: any) {
            return {
                success: false,
                error: `Failed to send email: ${error.message}`
            };
        }
    }
};
