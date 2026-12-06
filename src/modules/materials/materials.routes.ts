import { Router } from 'express';
import { createMaterialSchema, type CreateMaterialInput, type Material, type UserProfile } from '@brightminds/shared';
import { FieldValue, collectionOf } from '../../config/firebase';
import { bucket, claimUpload, toMedia, type StoredFile } from '../../config/storage';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { audit } from '../../security/audit';
import { assertGroupAccess } from '../../security/ownership';
import { isStaff, visibleGroups } from '../../security/scope';
import { ApiError } from '../../utils/api-error';
import { toIso } from '../../utils/dates';
import { asyncHandler, ok } from '../../utils/http';
import { groupsRepository } from '../groups/groups.repository';
import { notificationsService } from '../notifications/notifications.service';

const col = () => collectionOf('materials');
async function toMaterial(s: FirebaseFirestore.DocumentSnapshot): Promise<Material> {
  const d = s.data()!;
  const file = d.file as StoredFile | undefined;
  const url = file ? (await toMedia(file)).url : d.url; // stored files get a fresh signed link on every read
  return { id: s.id, title: d.title, description: d.description, type: d.type, url,
    file: file ? { name: file.name, contentType: file.contentType, size: file.size } : undefined,
    courseId: d.courseId, groupIds: d.groupIds ?? [], createdBy: d.createdBy, createdByName: d.createdByName ?? '', createdAt: toIso(d.createdAt) };
}

export const materialsService = {
  /** Staff and teachers see every material; families see the general ones plus those for their groups. */
  async list(user: UserProfile) {
    const docs = (await col().get()).docs;
    const groups = user.role === 'TEACHER' || isStaff(user) ? null : await visibleGroups(user);
    const allowed = groups === null ? docs : docs.filter((d) => {
      const g: string[] = d.data().groupIds ?? [];
      return !g.length || g.some((id) => groups.some((x) => x.id === id));
    });
    return (await Promise.all(allowed.map(toMaterial))).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  },
  async create(user: UserProfile, input: CreateMaterialInput) {
    const groupIds = input.groupIds ?? [];
    if (!isStaff(user)) {
      // A teacher's material must target their own groups; school-wide material is the admin's call.
      if (!groupIds.length) throw new ApiError(422, 'GROUP_REQUIRED', 'Choose at least one of your groups');
      for (const g of groupIds) assertGroupAccess(user, await groupsRepository.get(g));
    }
    const file = input.file ? await claimUpload(user, input.file) : undefined;
    const ref = col().doc();
    await ref.set({ ...input, file, groupIds, createdBy: user.id, createdByName: user.displayName, createdAt: FieldValue.serverTimestamp() });
    await audit(user.id, 'material.created', { type: 'material', id: ref.id });
    if (groupIds.length) {
      await notificationsService.send(await notificationsService.groupAudience(groupIds),
        { type: 'material', event: 'materialCreated', params: { title: input.title }, title: input.title, body: String(input.description ?? ''), link: '/app/materials' }, user.id);
    }
    return toMaterial(await ref.get());
  },
  async remove(user: UserProfile, id: string) {
    const s = await col().doc(id).get();
    if (!s.exists) throw ApiError.notFound('Material not found');
    if (!isStaff(user) && s.data()!.createdBy !== user.id) throw ApiError.notFound('Material not found');
    const file = s.data()!.file as StoredFile | undefined;
    await s.ref.delete();
    if (file) await bucket().file(file.path).delete({ ignoreNotFound: true }).catch(() => undefined);
    await audit(user.id, 'material.deleted', { type: 'material', id });
  },
};

export const materialsRoutes = Router();
materialsRoutes.use(authenticate);
materialsRoutes.get('/', requirePermission('material:read'), asyncHandler(async (req, res) => ok(res, await materialsService.list(req.user!))));
materialsRoutes.post('/', requirePermission('material:manage'), validate(createMaterialSchema), asyncHandler(async (req, res) => ok(res, await materialsService.create(req.user!, req.body), 'Material created', 201)));
materialsRoutes.delete('/:id', requirePermission('material:manage'), asyncHandler(async (req, res) => { await materialsService.remove(req.user!, req.params.id); ok(res, null, 'Deleted'); }));
