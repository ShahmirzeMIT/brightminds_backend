import { Router } from 'express';
import { enquirySchema, STAFF_ROLES, TEACHER_PROGRAMS, type EnquiryInput } from '@brightminds/shared';
import { FieldValue, collectionOf } from '../../config/firebase';
import { enquiryLimiter } from '../../middleware/rate-limiter';
import { validate } from '../../middleware/validate';
import { asyncHandler, ok } from '../../utils/http';
import { notificationsService } from '../notifications/notifications.service';

/**
 * Trial-lesson and course requests from the public website. No sign-in: the request is stored and every
 * active admin gets a notification with the parent's name and phone so they can call back.
 */
export const enquiriesService = {
  async create(input: EnquiryInput) {
    const { website, ...data } = input;
    if (website) return; // honeypot filled in: a bot. Answer as if it worked, store nothing.
    const ref = await collectionOf('enquiries').add({ ...data, status: 'new', createdAt: FieldValue.serverTimestamp() });
    const admins = await collectionOf('users').where('role', 'in', STAFF_ROLES).where('status', '==', 'active').get();
    // `program` is a key; the reader's app turns it into the programme name in their language
    const adult = TEACHER_PROGRAMS.includes(data.program);
    const params = { name: data.parentName, phone: data.phone, age: String(data.childAge ?? ''), program: data.program };
    await notificationsService.send(admins.docs.map((d) => d.id), {
      type: 'enquiry', event: adult ? 'courseRequested' : 'trialRequested', params,
      title: `${adult ? 'Teacher training' : 'Trial lesson'} request: ${data.parentName}`,
      body: [data.phone, data.program, adult ? '' : `age ${data.childAge}`, data.message ?? ''].filter(Boolean).join(' · '),
    });
    return ref.id;
  },
};

export const enquiriesRoutes = Router();
enquiriesRoutes.post('/', enquiryLimiter, validate(enquirySchema), asyncHandler(async (req, res) => {
  await enquiriesService.create(req.body);
  ok(res, null, 'Request received', 201);
}));
