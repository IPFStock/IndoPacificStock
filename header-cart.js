(function () {
  var KEY = "ipfstock-license-cart-v1";

  function readItems() {
    try {
      var parsed = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(parsed)
        ? parsed.filter(function (item) { return item && item.slug; })
        : [];
    } catch (err) {
      return [];
    }
  }

  function paint() {
    var count = readItems().length;
    document.querySelectorAll("[data-cart-count]").forEach(function (el) {
      el.textContent = String(count);
      el.hidden = count === 0;
    });
  }

  function specValue(label) {
    var nodes = document.querySelectorAll(".spec-grid dt");
    for (var i = 0; i < nodes.length; i++) {
      if ((nodes[i].textContent || "").trim() !== label) continue;
      var value = nodes[i].nextElementSibling;
      return value ? value.textContent.trim() : "";
    }
    return "";
  }

  function queryParam(href, name) {
    try {
      return new URL(href, location.origin).searchParams.get(name) || "";
    } catch (err) {
      return "";
    }
  }

  function mountClipCart() {
    var link = document.querySelector('a.btn-primary[href*="inquire.html?clip="]');
    if (!link || document.getElementById("clip-add-cart") || !link.parentElement) return;

    var slug = queryParam(link.getAttribute("href"), "clip");
    if (!slug) return;

    var button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-secondary";
    button.id = "clip-add-cart";
    button.textContent = "Add to clip bin";
    link.parentElement.insertBefore(button, link.nextSibling);

    var rate = document.createElement("p");
    rate.className = "page-meta";
    rate.id = "clip-rate";
    rate.hidden = true;
    link.parentElement.parentElement.insertBefore(rate, link.parentElement);

    function pageItem(record) {
      var fallbackTitle = document.querySelector("h1");
      return {
        slug: slug,
        reelId: (record && record.reelId) || queryParam(link.getAttribute("href"), "id") || specValue("Clip ID") || slug,
        title: (record && record.title) || queryParam(link.getAttribute("href"), "title") || (fallbackTitle ? fallbackTitle.textContent.trim() : slug),
        licenseLabel: (record && record.licenseLabel) || "Commercial",
        tierLabel: (record && record.tierLabel) || "Standard",
        duration: (record && record.duration) || specValue("Duration"),
        region: (record && record.region) || specValue("Region"),
      };
    }

    function showRate(record) {
      if (!record) return;
      var bits = [];
      if (record.licenseLabel === "Editorial Use Only") {
        bits.push("Editorial use only. Not available for advertising.");
      }
      if (record.rateLine) bits.push(record.rateLine);
      if (!bits.length) return;
      rate.hidden = false;
      rate.textContent = bits.join(" ");
    }

    fetch("/videos/clip-license-index.json")
      .then(function (res) { return res.ok ? res.json() : {}; })
      .catch(function () { return {}; })
      .then(function (index) {
        var record = index && index[slug] ? index[slug] : null;
        var cart = new window.IPFStockCart.LicenseCart();
        showRate(record);
        button.textContent = cart.has(slug) ? "In clip bin" : "Add to clip bin";
        button.addEventListener("click", function () {
          if (cart.has(slug)) {
            cart.remove(slug);
            button.textContent = "Add to clip bin";
          } else {
            cart.add(pageItem(record));
            button.textContent = "In clip bin";
          }
          paint();
        });
      });
  }

  function ensureCart(done) {
    if (window.IPFStockCart && window.IPFStockCart.LicenseCart) {
      done();
      return;
    }
    var script = document.createElement("script");
    script.src = "/cart.js?v=3";
    script.onload = done;
    document.body.appendChild(script);
  }

  function start() {
    paint();
    if (document.querySelector('a.btn-primary[href*="inquire.html?clip="]')) {
      ensureCart(mountClipCart);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
