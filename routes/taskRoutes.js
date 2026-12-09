const router = require('express').Router();
const requireAuth = require('../middleware/auth');
const uploadSingle = require('../middleware/upload');
const ctrl = require('../controllers/taskController');

router.use(requireAuth); // every task route needs a valid session

router.route('/').get(ctrl.listTasks).post(ctrl.createTask);
router.route('/:id').get(ctrl.getTask).patch(ctrl.updateTask).delete(ctrl.deleteTask);

router.post('/:id/attachments', uploadSingle, ctrl.addAttachment);
router.delete('/:id/attachments/:attachmentId', ctrl.removeAttachment);
router.get('/:id/attachments/:attachmentId/file', ctrl.downloadAttachment);

router.post('/:id/summary', ctrl.summarise);
router.post('/:id/ask', ctrl.ask);

module.exports = router;
