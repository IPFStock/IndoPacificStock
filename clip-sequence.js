(function () {
  'use strict';

  var host = document.getElementById('clip-sequence');
  if (!host) return;

  var slug = host.getAttribute('data-slug') || '';
  if (!slug) return;

  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function cameraCard(fileName) {
    return String(fileName || '').split('_')[0].toUpperCase();
  }

  function sheetFileToMp4(name) {
    var trimmed = String(name || '').trim();
    if (!trimmed) return '';
    if (/\.mp4$/i.test(trimmed)) return trimmed.toLowerCase();
    var base = trimmed.replace(/\.[^/.]+$/, '');
    return (base.replace(/_\d{3}$/, '') + '.mp4').toLowerCase();
  }

  function parseCsvRecords(text) {
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    var source = String(text || '');
    for (var i = 0; i < source.length; i += 1) {
      var ch = source[i];
      if (inQuotes) {
        if (ch === '"') {
          if (source[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch !== '\r') {
        field += ch;
      }
    }
    if (field || row.length) {
      row.push(field);
      rows.push(row);
    }
    return rows;
  }

  function sheetOrderMap(csvText) {
    var records = parseCsvRecords(csvText);
    var header = records[0] || [];
    var fileIndex = -1;
    for (var i = 0; i < header.length; i += 1) {
      if (/^(file name|clip name)$/i.test(String(header[i] || '').trim())) {
        fileIndex = i;
        break;
      }
    }
    var order = {};
    if (fileIndex < 0) return order;
    records.slice(1).forEach(function (record, index) {
      var mp4 = sheetFileToMp4(record[fileIndex]);
      if (mp4 && order[mp4] == null) order[mp4] = index + 2;
    });
    return order;
  }

  function clipFileName(clip) {
    var specs = clip.technicalSpecs || {};
    return specs.fileName || specs.originalCameraCode || '';
  }

  function cartItem(clip, license) {
    var specs = clip.technicalSpecs || {};
    return {
      slug: clip.slug,
      reelId: (license && license.reelId) || specs.originalCameraCode || specs.fileName || clip.slug,
      title: (license && license.title) || clip.title || clip.slug,
      licenseLabel: (license && license.licenseLabel) || 'Commercial',
      tierLabel: (license && license.tierLabel) || 'Standard',
      duration: (license && license.duration) || specs.duration || '',
      region: (license && license.region) || clip.region || '',
    };
  }

  function ensureCart(done) {
    if (window.IPFStockCart && window.IPFStockCart.LicenseCart) {
      done();
      return;
    }
    var script = document.createElement('script');
    script.src = '/cart.js?v=3';
    script.onload = done;
    document.body.appendChild(script);
  }

  function paintButtons(cart) {
    host.querySelectorAll('[data-bin-slug]').forEach(function (button) {
      var itemSlug = button.getAttribute('data-bin-slug');
      button.textContent = cart.has(itemSlug) ? 'In clip bin' : 'Add to clip bin';
    });
    var allBtn = host.querySelector('[data-bin-all]');
    if (!allBtn) return;
    var slugs = String(allBtn.getAttribute('data-bin-slugs') || '').split(',').filter(Boolean);
    var allIn = slugs.length > 0 && slugs.every(function (itemSlug) { return cart.has(itemSlug); });
    allBtn.textContent = allIn ? 'Sequence in clip bin' : 'Add sequence to clip bin';
  }

  Promise.all([
    fetch('/videos/catalog.json').then(function (res) { return res.ok ? res.json() : { clips: [] }; }),
    fetch('/MasterMetaData.csv').then(function (res) { return res.ok ? res.text() : ''; }),
    fetch('/videos/clip-license-index.json').then(function (res) { return res.ok ? res.json() : {}; }).catch(function () { return {}; }),
  ]).then(function (results) {
    var catalog = (results[0] && results[0].clips) || [];
    var order = sheetOrderMap(results[1] || '');
    var licenseIndex = results[2] || {};
    var current = null;
    catalog.forEach(function (clip) {
      if (clip.slug === slug) current = clip;
    });
    if (!current) return;
    if (Number(current.rating) === 1) return;

    var species = String(current.species || '').trim().toLowerCase();
    var card = cameraCard(clipFileName(current));
    if (!species || !card) return;

    var sequence = catalog.filter(function (clip) {
      if (Number(clip.rating) === 1) return false;
      if (String(clip.species || '').trim().toLowerCase() !== species) return false;
      return cameraCard(clipFileName(clip)) === card;
    }).sort(function (a, b) {
      var fileA = String(clipFileName(a) || '').toLowerCase();
      var fileB = String(clipFileName(b) || '').toLowerCase();
      var orderA = order[fileA] || Number.POSITIVE_INFINITY;
      var orderB = order[fileB] || Number.POSITIVE_INFINITY;
      if (orderA !== orderB) return orderA - orderB;
      return fileA.localeCompare(fileB);
    });

    if (sequence.length < 2) return;

    var slugs = sequence.map(function (clip) { return clip.slug; }).join(',');
    var items = sequence.map(function (clip, index) {
      var currentClass = clip.slug === slug ? ' is-current' : '';
      var currentAttr = clip.slug === slug ? ' aria-current="true"' : '';
      var label = clip.slug === slug ? 'This clip' : ((index + 1) + ' of ' + sequence.length);
      return (
        '<div class="clip-sequence-item' + currentClass + '"' + currentAttr + '>' +
          '<a href="/clip/' + encodeURIComponent(clip.slug) + '/">' +
            '<img src="/thumbs/' + encodeURIComponent(clip.slug) + '.jpg" alt="">' +
            '<span class="clip-sequence-step">' + escapeHtml(label) + '</span>' +
            '<span class="clip-sequence-name">' + escapeHtml(clip.title || clip.slug) + '</span>' +
          '</a>' +
          '<button type="button" class="clip-sequence-add" data-bin-slug="' + escapeHtml(clip.slug) + '">Add to clip bin</button>' +
        '</div>'
      );
    }).join('');

    host.hidden = false;
    host.innerHTML =
      '<h2 id="clip-sequence-heading">' + escapeHtml(current.species) + ' sequence</h2>' +
      '<p class="page-meta">Same species on this camera card, in catalog sheet order.</p>' +
      '<button type="button" class="clip-sequence-add-all" data-bin-all data-bin-slugs="' + escapeHtml(slugs) + '">Add sequence to clip bin</button>' +
      '<div class="clip-sequence-strip">' + items + '</div>';
    host.setAttribute('aria-labelledby', 'clip-sequence-heading');

    function paintHeader(cart) {
      var count = cart.count();
      document.querySelectorAll('[data-cart-count]').forEach(function (el) {
        el.textContent = String(count);
        el.hidden = count === 0;
      });
      var pageBtn = document.getElementById('clip-add-cart');
      if (pageBtn) pageBtn.textContent = cart.has(slug) ? 'In clip bin' : 'Add to clip bin';
    }

    ensureCart(function () {
      var cart = new window.IPFStockCart.LicenseCart();
      paintButtons(cart);
      cart.onChange(function () {
        paintButtons(cart);
        paintHeader(cart);
      });
      host.addEventListener('click', function (event) {
        var allBtn = event.target.closest('[data-bin-all]');
        if (allBtn) {
          sequence.forEach(function (clip) {
            cart.add(cartItem(clip, licenseIndex[clip.slug]));
          });
          paintButtons(cart);
          paintHeader(cart);
          return;
        }
        var button = event.target.closest('[data-bin-slug]');
        if (!button) return;
        var itemSlug = button.getAttribute('data-bin-slug');
        var clip = sequence.filter(function (item) { return item.slug === itemSlug; })[0];
        if (!clip) return;
        if (cart.has(itemSlug)) cart.remove(itemSlug);
        else cart.add(cartItem(clip, licenseIndex[itemSlug]));
        paintButtons(cart);
        paintHeader(cart);
      });
    });
  }).catch(function () {});
})();
