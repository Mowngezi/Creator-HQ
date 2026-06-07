// lib/creatorData.mjs
//
// extractCreatorData: parse an untrusted multipart/urlencoded form body into the
// stored creator record shape. Pure function (body in, object out) — no I/O, no
// env. Lives in its own module so it can be unit-tested without booting the
// Express app or its storage layer.
//
// Form fields arrive as either a scalar (one row) or an array (repeated rows),
// so every repeated field is normalised with [].concat(...) before mapping.

export function extractCreatorData(body) {
  // New nested Rates structure (approved for future growth)
  const rates = {
    hourly: Number(body['rate_hourly']) || 0,
    packages: {
      "3h": Number(body['rate_3h']) || 0,
      "4h": Number(body['rate_4h']) || 0,
      "8h": Number(body['rate_8h']) || 0
    }
  };

  // Legacy/Custom rates
  const rateLabels = [].concat(body['rate_label'] || []);
  const rateAmounts = [].concat(body['rate_amount'] || []);
  const rateNotes = [].concat(body['rate_note'] || []);
  const customRates = rateLabels
    .map((label, i) => ({
      label: String(label || '').trim(),
      amount: Number(rateAmounts[i]) || 0,
      note: String(rateNotes[i] || '').trim()
    }))
    .filter(r => r.label || r.amount > 0);

  const workBrands = [].concat(body['work_brand'] || []);
  const workNotes = [].concat(body['work_note'] || []);
  const workPreview = workBrands
    .map((brand, i) => ({
      brand: String(brand || '').trim(),
      note: String(workNotes[i] || '').trim(),
    }))
    .filter(w => w.brand);

  const reach = [].concat(body['reach_label'] || []).map((label, i) => ({
    label: String(label || '').trim(),
    value: String([].concat(body['reach_value'] || [])[i] || '').trim()
  })).filter(r => r.label);

  const bioParagraphs = [].concat(body['bio_paragraph'] || []).map(p => String(p).trim()).filter(Boolean);
  const pillarLabels = [].concat(body['pillar_label'] || []);
  const pillarTexts = [].concat(body['pillar_text'] || []);
  const bioPillars = pillarLabels
    .map((label, i) => ({
      label: String(label || '').trim(),
      text: String(pillarTexts[i] || '').trim()
    }))
    .filter(p => p.label || p.text);

  const platformNames = [].concat(body['platform_name'] || []);
  const platformsArr = platformNames.map((name, i) => ({
    name: String(name || '').trim(),
    followers: String([].concat(body['platform_followers'] || [])[i] || '').trim(),
    monthlyReach: String([].concat(body['platform_reach'] || [])[i] || '').trim()
  })).filter(p => p.name);

  const audience = {
    gender: {
      male: String(body['audience_male'] || '').trim(),
      female: String(body['audience_female'] || '').trim()
    },
    age: [].concat(body['audience_age_range'] || []).map((range, i) => ({
      range: String(range || '').trim(),
      percentage: String([].concat(body['audience_age_pct'] || [])[i] || '').trim()
    })).filter(a => a.range),
    locations: [].concat(body['audience_location'] || []).map((loc, i) => ({
      name: String(loc || '').trim(),
      percentage: String([].concat(body['audience_location_pct'] || [])[i] || '').trim()
    })).filter(l => l.name)
  };

  const brandNames = [].concat(body['brand_name'] || []);
  const brandCats = [].concat(body['brand_category'] || []);
  const brands = brandNames
    .map((name, i) => {
      // Evidence URLs — up to 3 per brand (max density rule)
      const evidence = [
        String(body[`brand_${i}_evidence_0`] || '').trim(),
        String(body[`brand_${i}_evidence_1`] || '').trim(),
        String(body[`brand_${i}_evidence_2`] || '').trim()
      ].filter(Boolean);

      return {
        name: String(name || '').trim(),
        category: String(brandCats[i] || '').trim(),
        evidence
      };
    })
    .filter(b => b.name);

  const packagesArr = [].concat(body['package_name'] || []).map((name, i) => ({
    name: String(name || '').trim(),
    price: String([].concat(body['package_price'] || [])[i] || '').trim(),
    description: String([].concat(body['package_desc'] || [])[i] || '').trim(),
    highlight: [].concat(body['package_highlight'] || []).includes(String(i))
  })).filter(p => p.name);

  // Name is stored as a single string at the top level so the renderer can do
  // creator.name.trim() without crashing (templates predate the structured form
  // and Khanyi's seed uses a string). The structured first/last is preserved
  // under nameDetails for any future "Hi {first}" use case.
  const fullName = String(body.name || '').trim()
    || [String(body.name_first || '').trim(), String(body.name_last || '').trim()].filter(Boolean).join(' ').trim();

  // bio: keep a string at the top level for the renderer (Khanyi's seed shape).
  // Paragraphs and pillars are also exposed via bioParagraphs / bioPillars at the
  // top level so newer template paths can use them. The legacy `bio` field gets
  // the full prose: prefer body.bio (textarea), fall back to joined paragraphs.
  const bioText = String(body.bio || '').trim()
    || bioParagraphs.join('\n\n').trim();

  return {
    name: fullName,
    nameDetails: {
      first: String(body.name_first || '').trim(),
      last: String(body.name_last || '').trim(),
      full: fullName,
    },
    role: String(body.role || '').trim(),
    subtitle: String(body.subtitle || '').trim(),
    handle: String(body.handle || '').trim(),
    niche: String(body.niche || '').trim() || null,
    location: String(body.location || '').trim() || null,
    tagline: String(body.tagline || '').trim(),
    bio: bioText,
    bioParagraphs,
    bioPillars,
    contact: (() => {
      const phone     = String(body.phone     || '').trim() || null;
      const whatsapp  = body.wa_same === 'on'
        ? phone
        : (String(body.whatsapp || '').trim() || phone || null);
      return {
        email:    String(body.email || '').trim() || null,
        note:     String(body.contact_note || '').trim(),
        phone,
        whatsapp,
      };
    })(),
    email: String(body.email || '').trim() || null,
    platformsOld: {
      instagram: {
        handle: String(body.ig_handle || '').trim(),
        followers: Number(body.ig_followers) || 0,
        engagement: Number(body.ig_engagement) || 0,
      },
      tiktok: {
        handle: String(body.tt_handle || '').trim(),
        followers: Number(body.tt_followers) || 0,
        engagement: Number(body.tt_engagement) || 0,
      },
      youtube: {
        handle: String(body.yt_handle || '').trim(),
        followers: Number(body.yt_followers) || 0,
        avgViews: Number(body.yt_avg_views) || 0,
      },
    },
    reach,
    platforms: platformsArr,
    audience,
    brands,
    packages: packagesArr,
    rates,
    customRates,
    workPreview
  };
}
