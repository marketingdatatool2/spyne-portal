const router = require('express').Router();
const { query } = require('../db/pool');
const { generateId, writeLog } = require('../db/helpers');
const { requireAuth, requireAdmin } = require('../middleware/auth');

// GET /api/leads
router.get('/', requireAuth, async (req, res, next) => {
  try {
    let leadsResult;

    if (req.user.role === 'admin') {
      leadsResult = await query(`
        SELECT l.*,
               u.name  AS affiliate_name,
               u.email AS affiliate_email
        FROM leads l
        JOIN users u ON u.id = l.affiliate_id
        WHERE l.status != 'rejected'
        ORDER BY l.created_at DESC
      `);
    } else {
      leadsResult = await query(`
        SELECT l.*,
               u.name  AS affiliate_name,
               u.email AS affiliate_email
        FROM leads l
        JOIN users u ON u.id = l.affiliate_id
        WHERE l.affiliate_id = $1
          AND l.status != 'rejected'
        ORDER BY l.created_at DESC
      `, [req.user.id]);
    }

    // For submitted leads, attach deal details
    const leads = await Promise.all(leadsResult.rows.map(async (l) => {
      const lead = {
        id:            l.id,
        icpName:       l.icp_name,
        icpEmail:      l.icp_email,
        rooftop:       l.rooftop,
        group:         l.grp,
        demoDate:      l.demo_date,
        status:        l.status,
        affiliateId:   l.affiliate_id,
        affiliateName: l.affiliate_name,
        createdAt:     l.created_at,
      };

      if (l.status === 'submitted') {
        const dealRes = await query('SELECT * FROM deals WHERE lead_id = $1 LIMIT 1', [l.id]);
        const d = dealRes.rows[0];
        if (d) {
          lead.details = {
            stage:           d.stage,
            demoDate:        d.demo_date,
            potentialArr:    Number(d.potential_arr),
            rooftopName:     d.rooftop_name,
            groupName:       d.group_name,
            numRooftops:     d.num_rooftops,
            totalInventory:  d.total_inventory,
            crm:             d.crm,
            icpName:         d.icp_name,
            icpEmail:        d.icp_email,
            icpPhone:        d.icp_phone,
            location:        d.location,
            products:        d.products ? d.products.split(', ').filter(Boolean) : [],
            arrSales:        Number(d.arr_sales   || 0),
            expectedClosure: d.expected_closure   || '',
            arrClosed:       Number(d.arr_closed  || 0),
            closedOn:        d.closed_on           || '',
            productClosed:   d.product_closed      || '',
          };
        }
      }
      return lead;
    }));

    res.json({ leads });
  } catch (e) { next(e); }
});

// POST /api/leads — affiliate submits a new lead for approval
router.post('/', requireAuth, async (req, res, next) => {
  try {
    if (req.user.role !== 'affiliate') {
      return res.status(403).json({ error: 'Only affiliates can submit leads' });
    }
    const { icpName, icpEmail, rooftop, group, demoDate } = req.body;
    if (!rooftop) return res.status(400).json({ error: 'Rooftop name is required' });

    const id = generateId('lead');
    await query(
      `INSERT INTO leads (id, affiliate_id, icp_name, icp_email, rooftop, grp, demo_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, req.user.id, icpName || '', icpEmail || '', rooftop, group || rooftop, demoDate || '']
    );
    await writeLog(query, 'submitLead', req.user.email, `New lead: ${icpName || '—'} @ ${rooftop}`);

    const row = await query('SELECT * FROM leads WHERE id = $1', [id]);
    const l   = row.rows[0];
    res.json({
      lead: {
        id: l.id, icpName: l.icp_name, icpEmail: l.icp_email,
        rooftop: l.rooftop, group: l.grp, demoDate: l.demo_date,
        status: l.status, affiliateId: l.affiliate_id, createdAt: l.created_at,
      },
    });
  } catch (e) { next(e); }
});

// PATCH /api/leads/:id/status — admin approves or rejects
router.patch('/:id/status', requireAdmin, async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Status must be "approved" or "rejected"' });
    }
    const result = await query(
      `UPDATE leads SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id`,
      [status, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Lead not found' });

    await writeLog(query, 'updateLeadStatus', req.user.email, `Lead ${req.params.id} → ${status}`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// PATCH /api/leads/:id — admin or affiliate (own leads in pending/approved/submitted) edits lead fields
router.patch('/:id', requireAuth, async (req, res, next) => {
  try {
    const leadRes = await query('SELECT * FROM leads WHERE id = $1', [req.params.id]);
    const lead = leadRes.rows[0];
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    // Affiliates can only edit their own leads, and only in editable stages
    if (req.user.role !== 'admin') {
      if (lead.affiliate_id !== req.user.id)
        return res.status(403).json({ error: 'Not your lead' });
      if (!['pending', 'approved', 'submitted'].includes(lead.status))
        return res.status(403).json({ error: 'Lead cannot be edited in its current stage' });
    }

    const { icpName, icpEmail, rooftop, group, demoDate } = req.body;
    await query(
      `UPDATE leads SET
         icp_name   = COALESCE($1, icp_name),
         icp_email  = COALESCE($2, icp_email),
         rooftop    = COALESCE($3, rooftop),
         grp        = COALESCE($4, grp),
         demo_date  = COALESCE($5, demo_date),
         updated_at = NOW()
       WHERE id = $6`,
      [icpName||null, icpEmail||null, rooftop||null, group||null, demoDate||null, req.params.id]
    );
    await writeLog(query, 'editLead', req.user.email, `Edited lead ${req.params.id}`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// DELETE /api/leads/:id — affiliate deletes their own pending lead
router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const leadRes = await query('SELECT * FROM leads WHERE id = $1', [req.params.id]);
    const lead = leadRes.rows[0];
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (req.user.role === 'affiliate' && lead.affiliate_id !== req.user.id)
      return res.status(403).json({ error: 'Not your lead' });
    if (req.user.role === 'affiliate' && lead.status !== 'pending')
      return res.status(400).json({ error: 'Only pending leads can be deleted' });

    await query('DELETE FROM leads WHERE id = $1', [req.params.id]);
    await writeLog(query, 'deleteLead', req.user.email, `Lead ${req.params.id} (${lead.rooftop}) deleted`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// PATCH /api/leads/:id/deal-stage — admin updates deal stage + stage-specific fields
router.patch('/:id/deal-stage', requireAdmin, async (req, res, next) => {
  try {
    const { stage, arrSales, expectedClosure, arrClosed, closedOn, productClosed } = req.body;
    const valid = ['Demo Scheduled','Demo Accepted','In Discussion','Closed Lost','Contract Closed'];
    if (!valid.includes(stage)) return res.status(400).json({ error: 'Invalid stage value' });

    const result = await query(
      `UPDATE deals SET
         stage            = $1,
         arr_sales        = COALESCE($2, arr_sales),
         expected_closure = COALESCE($3, expected_closure),
         arr_closed       = COALESCE($4, arr_closed),
         closed_on        = COALESCE($5, closed_on),
         product_closed   = COALESCE($6, product_closed)
       WHERE lead_id = $7 RETURNING id`,
      [stage, arrSales||null, expectedClosure||null, arrClosed||null, closedOn||null, productClosed||null, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'No deal found for this lead' });
    await writeLog(query, 'updateDealStage', req.user.email, `Lead ${req.params.id} → stage: ${stage}`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// POST /api/leads/:id/details — affiliate submits (or re-edits) prospect details
router.post('/:id/details', requireAuth, async (req, res, next) => {
  try {
    const { details } = req.body;
    if (!details) return res.status(400).json({ error: 'Details are required' });

    const leadRes = await query('SELECT * FROM leads WHERE id = $1', [req.params.id]);
    const lead    = leadRes.rows[0];
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (!['approved', 'submitted'].includes(lead.status)) {
      return res.status(400).json({ error: 'Lead must be approved before submitting details' });
    }
    // Affiliates can only edit their own leads
    if (req.user.role !== 'admin' && lead.affiliate_id !== req.user.id) {
      return res.status(403).json({ error: 'Not your lead' });
    }

    const d = details;
    const existingDeal = await query('SELECT id FROM deals WHERE lead_id = $1', [req.params.id]);

    if (existingDeal.rows.length > 0) {
      // Re-edit: UPDATE existing deal (preserve stage set by admin)
      await query(
        `UPDATE deals SET
           demo_date       = COALESCE($1, demo_date),
           potential_arr   = COALESCE($2, potential_arr),
           rooftop_name    = COALESCE($3, rooftop_name),
           group_name      = COALESCE($4, group_name),
           num_rooftops    = COALESCE($5, num_rooftops),
           total_inventory = COALESCE($6, total_inventory),
           crm             = COALESCE($7, crm),
           icp_name        = COALESCE($8, icp_name),
           icp_email       = COALESCE($9, icp_email),
           icp_phone       = COALESCE($10, icp_phone),
           location        = COALESCE($11, location),
           products        = COALESCE($12, products)
         WHERE lead_id = $13`,
        [
          d.demoDate       || null,
          parseFloat(d.potentialArr) || null,
          d.rooftopName    || null,
          d.groupName      || null,
          d.numRooftops    || null,
          d.totalInventory || null,
          d.crm            || null,
          d.icpName        || null,
          d.icpEmail       || null,
          d.icpPhone       || null,
          d.location       || null,
          Array.isArray(d.products) ? d.products.join(', ') : (d.products || null),
          req.params.id,
        ]
      );
      await writeLog(query, 'editLeadDetails', req.user.email, `Deal details updated for lead ${req.params.id}`);
    } else {
      // First submission: INSERT new deal
      const id = generateId('deal');
      await query(
        `INSERT INTO deals
           (id, lead_id, affiliate_id, stage, demo_date, potential_arr,
            rooftop_name, group_name, num_rooftops, total_inventory, crm,
            icp_name, icp_email, icp_phone, location, products)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          id, req.params.id, req.user.id,
          'Demo Scheduled',
          d.demoDate       || lead.demo_date || '',
          parseFloat(d.potentialArr) || 0,
          d.rooftopName    || lead.rooftop || '',
          d.groupName      || lead.grp     || '',
          d.numRooftops    || '',
          d.totalInventory || '',
          d.crm            || '',
          d.icpName        || lead.icp_name  || '',
          d.icpEmail       || lead.icp_email || '',
          d.icpPhone       || '',
          d.location       || '',
          Array.isArray(d.products) ? d.products.join(', ') : (d.products || ''),
        ]
      );
      await query(
        `UPDATE leads SET status = 'submitted', updated_at = NOW() WHERE id = $1`,
        [req.params.id]
      );
      await writeLog(query, 'submitLeadDetails', req.user.email, `Deal submitted for lead ${req.params.id}`);
    }

    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
