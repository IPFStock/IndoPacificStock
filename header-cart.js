(function () {
  var KEY = "ipfstock-license-cart-v1";

  function paint() {
    var count = 0;
    try {
      var parsed = JSON.parse(localStorage.getItem(KEY) || "[]");
      count = Array.isArray(parsed)
        ? parsed.filter(function (item) { return item && item.slug; }).length
        : 0;
    } catch (err) {
      count = 0;
    }
    document.querySelectorAll("[data-cart-count]").forEach(function (el) {
      el.textContent = String(count);
      el.hidden = count === 0;
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", paint);
  } else {
    paint();
  }
})();
