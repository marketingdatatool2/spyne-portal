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
            stage:          d.stage,
            demoDate:       d.demo_date,
            potentialArr:   Number(d.potential_arr),
            rooftopName:    d.rooftop_name,
            groupName:      d.group_name,
            numRooftops:    d.num_rooftops,
            totalInventory: d.total_inventory,
            crm:            d.crm,
            icpName:        d.icp_name,
            icpEmail:       d.icp_email,
            icpPhone:       d.icp_phone,
            location:       d.location,
            products:       d.products ? d.products.split(', ').filter(Boolean) : [],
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

// POST /api/leads/:id/details — affiliate submits filled prospect details
router.post('/:id/details', requireAuth, async (req, res, next) => {
  try {
    const { details } = req.body;
    if (!details) return res.status(400).json({ error: 'Details are required' });

    // Verify lead exists and is approved
    const leadRes = await query('SELECT * FROM leads WHERE id = $1', [req.params.id]);
    const lead    = leadRes.rows[0];
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (lead.status !== 'approved') {
      return res.status(400).json({ error: 'Lead must be approved before submitting details' });
    }

    const d  = details;
    const id = generateId('deal');

    await query(
      `INSERT INTO deals
         (id, lead_id, affiliate_id, stage, demo_date, potential_arr,
          rooftop_name, group_name, num_rooftops, total_inventory, crm,
          icp_name, icp_email, icp_phone, location, products)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        id, req.params.id, req.user.id,
        d.stage || 'Demo Scheduled',
        d.demoDate || lead.demo_date || '',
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

    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
