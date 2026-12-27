const guestService = require('./guestService');

class GuestController {
  async getGuests(req, res, next) {
    try {
      const result = await guestService.getGuests(req.query);
      res.status(200).json({
        data: result.items,
        meta: result.meta,
      });
    } catch (err) {
      next(err);
    }
  }

  async syncGuests(req, res, next) {
    try {
      // Client-provided URLs are ignored. The upstream URL is server-only and
      // is always read from config.googleFormUrl.
      const result = await guestService.syncFromGoogleForm();
      res.status(200).json({ data: result });
    } catch (err) {
      next(err);
    }
  }

  async getGuestImage(req, res, next) {
    try {
      const image = await guestService.getGuestImage(req.params.id, req.params.index);
      res.set('Content-Type', image.mimeType);
      res.set('Cache-Control', 'private, no-store');
      res.set('Content-Disposition', `inline; filename="${image.filename}"`);
      res.sendFile(image.absolutePath, { dotfiles: 'deny' }, (error) => {
        if (error) {
          next(error);
        }
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new GuestController();
