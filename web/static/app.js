document.addEventListener("DOMContentLoaded", () => {
  // DOM Elements
  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("file-input");
  const modeSelect = document.getElementById("mode-select");
  const dpiSelect = document.getElementById("dpi-select");
  const dpiOptionWrapper = document.getElementById("dpi-option-wrapper");
  const queueSection = document.getElementById("queue-section");
  const queueCount = document.getElementById("queue-count");
  const fileQueueList = document.getElementById("file-queue-list");
  const btnClearQueue = document.getElementById("btn-clear-queue");
  const btnStartConvert = document.getElementById("btn-start-convert");
  const progressSection = document.getElementById("progress-section");
  const progressBarFill = document.getElementById("progress-bar-fill");
  const progressPercent = document.getElementById("progress-percent");
  const progressText = document.getElementById("progress-text");
  const resultsSection = document.getElementById("results-section");
  const resultsSummary = document.getElementById("results-summary");
  const resultsList = document.getElementById("results-list");
  const btnDownloadAllZip = document.getElementById("btn-download-all-zip");
  const btnOpenFolder = document.getElementById("btn-open-folder");

  // Modal Elements
  const previewModal = document.getElementById("preview-modal");
  const modalImg = document.getElementById("modal-img");
  const modalTitle = document.getElementById("modal-title");
  const modalClose = document.getElementById("modal-close");

  // Google Docs Elements
  const tabBtnFile = document.getElementById("tab-btn-file");
  const tabBtnGdoc = document.getElementById("tab-btn-gdoc");
  const tabBtnPdf = document.getElementById("tab-btn-pdf");
  const tabBtnPdfUnlock = document.getElementById("tab-btn-pdf-unlock");
  const sectionLocalFile = document.getElementById("section-local-file");
  const sectionGdoc = document.getElementById("section-gdoc");
  const sectionPdfSplit = document.getElementById("section-pdf-split");
  const sectionPdfUnlock = document.getElementById("section-pdf-unlock");
  const gdocUrlInput = document.getElementById("gdoc-url-input");
  const btnInspectGdoc = document.getElementById("btn-inspect-gdoc");
  const gdocLoading = document.getElementById("gdoc-loading-indicator");
  const gdocPreviewBox = document.getElementById("gdoc-preview-box");
  const gdocPreviewTitle = document.getElementById("gdoc-preview-title");
  const gdocTabsBadge = document.getElementById("gdoc-tabs-badge");
  const gdocDetectedBadge = document.getElementById("gdoc-detected-badge");
  const gdocAutoHint = document.getElementById("gdoc-auto-hint");
  const gdocSingleTabSelector = document.getElementById("gdoc-single-tab-selector");
  const gdocTabSelect = document.getElementById("gdoc-tab-select");
  const btnStartGdocConvert = document.getElementById("btn-start-gdoc-convert");

  // PDF Split Elements
  const pdfDropzone = document.getElementById("pdf-dropzone");
  const pdfFileInput = document.getElementById("pdf-file-input");
  const pdfFileBox = document.getElementById("pdf-file-box");
  const pdfSelectedName = document.getElementById("pdf-selected-name");
  const pdfSelectedSize = document.getElementById("pdf-selected-size");
  const pdfSelectedPages = document.getElementById("pdf-selected-pages");
  const btnPdfRemoveFile = document.getElementById("btn-pdf-remove-file");
  const pdfRangesContainer = document.getElementById("pdf-ranges-container");
  const pdfFixedContainer = document.getElementById("pdf-fixed-container");
  const pdfRangeInput = document.getElementById("pdf-range-input");
  const rangePreviewList = document.getElementById("range-preview-list");
  const rangePreviewError = document.getElementById("range-preview-error");
  const btnPresetRanges = document.getElementById("btn-preset-ranges");
  const btnClearRanges = document.getElementById("btn-clear-ranges");
  const pdfFixedCount = document.getElementById("pdf-fixed-count");
  const btnStartPdfSplit = document.getElementById("btn-start-pdf-split");

  // PDF Unlock Elements
  const pdfUnlockDropzone = document.getElementById("pdf-unlock-dropzone");
  const pdfUnlockFileInput = document.getElementById("pdf-unlock-file-input");
  const pdfUnlockBox = document.getElementById("pdf-unlock-box");
  const pdfUnlockFileList = document.getElementById("pdf-unlock-file-list");
  const pdfUnlockCount = document.getElementById("pdf-unlock-count");
  const btnPdfUnlockAddMore = document.getElementById("btn-pdf-unlock-add-more");
  const btnPdfUnlockClear = document.getElementById("btn-pdf-unlock-clear");
  const pdfUnlockPassword = document.getElementById("pdf-unlock-password");
  const btnTogglePdfPassword = document.getElementById("btn-toggle-pdf-password");
  const btnStartPdfUnlock = document.getElementById("btn-start-pdf-unlock");

  let selectedFiles = [];
  let selectedUnlockPdfFiles = [];
  let currentBatchId = null;
  let currentGdocData = null;
  let selectedPdfFile = null;
  let pdfTotalPages = null;

  // 1. Tải danh sách bộ chuyển đổi từ API
  async function loadConverters() {
    try {
      const res = await fetch("/api/converters");
      const data = await res.json();
      if (data && data.converters) {
        data.converters.forEach((c) => {
          const opt = document.createElement("option");
          opt.value = c.id;
          opt.textContent = `${c.name} (${c.supported_extensions.join(", ")})`;
          modeSelect.appendChild(opt);
        });
      }
    } catch (err) {
      console.error("Không thể tải danh sách converters:", err);
    }
  }
  loadConverters();

  // Ẩn/hiện tùy chọn DPI khi đổi chế độ
  modeSelect.addEventListener("change", () => {
    if (["txt_to_word", "pdf_split", "pdf_unlock", "webp_to_png"].includes(modeSelect.value)) {
      dpiOptionWrapper.style.display = "none";
    } else {
      dpiOptionWrapper.style.display = "block";
    }
  });

  // Source Navigation (Chuyển đổi giữa Tải file máy tính, Google Docs, Cắt PDF & Gỡ mật khẩu PDF)
  function switchTab(targetTab) {
    [tabBtnFile, tabBtnGdoc, tabBtnPdf, tabBtnPdfUnlock].forEach((btn) => btn && btn.classList.remove("active"));
    [sectionLocalFile, sectionGdoc, sectionPdfSplit, sectionPdfUnlock].forEach((sec) => sec && (sec.style.display = "none"));

    if (targetTab === "file") {
      tabBtnFile.classList.add("active");
      sectionLocalFile.style.display = "block";
    } else if (targetTab === "gdoc") {
      tabBtnGdoc.classList.add("active");
      sectionGdoc.style.display = "block";
    } else if (targetTab === "pdf") {
      tabBtnPdf.classList.add("active");
      sectionPdfSplit.style.display = "block";
    } else if (targetTab === "pdf-unlock") {
      if (tabBtnPdfUnlock) tabBtnPdfUnlock.classList.add("active");
      if (sectionPdfUnlock) sectionPdfUnlock.style.display = "block";
    }
  }

  tabBtnFile.addEventListener("click", () => switchTab("file"));
  tabBtnGdoc.addEventListener("click", () => switchTab("gdoc"));
  tabBtnPdf.addEventListener("click", () => switchTab("pdf"));
  if (tabBtnPdfUnlock) {
    tabBtnPdfUnlock.addEventListener("click", () => switchTab("pdf-unlock"));
  }

  // Phân tích và kiểm tra URL Google Docs
  async function inspectGoogleDocUrl() {
    const url = gdocUrlInput.value.trim();
    if (!url) return;

    if (!url.includes("docs.google.com/document/")) {
      alert("Đường dẫn không hợp lệ. Vui lòng nhập link dạng: https://docs.google.com/document/d/.../edit");
      return;
    }

    gdocLoading.style.display = "flex";
    gdocPreviewBox.style.display = "none";

    try {
      const res = await fetch("/api/gdoc/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      gdocLoading.style.display = "none";

      if (!data.success) {
        alert(data.error || "Không thể truy cập tài liệu Google Docs.");
        return;
      }

      currentGdocData = data;
      gdocPreviewTitle.textContent = data.title || "Tài liệu Google Docs";
      gdocTabsBadge.textContent = `${data.tab_count} tabs`;

      // Cập nhật selector tabs
      gdocTabSelect.innerHTML = "";
      data.tabs.forEach((t) => {
        const opt = document.createElement("option");
        opt.value = t.id;
        opt.textContent = `${t.title} (${t.id})`;
        gdocTabSelect.appendChild(opt);
      });

      if (data.detected_tab_id) {
        gdocDetectedBadge.style.display = "inline-block";
        gdocDetectedBadge.textContent = `Phát hiện 1 tab: "${data.detected_tab_title || data.detected_tab_id}"`;
        gdocAutoHint.textContent = `Tự động: Chỉ chuyển tab "${data.detected_tab_title || data.detected_tab_id}"`;
        gdocTabSelect.value = data.detected_tab_id;
      } else {
        gdocDetectedBadge.style.display = "inline-block";
        gdocDetectedBadge.textContent = `Link tổng (${data.tab_count} tabs)`;
        gdocAutoHint.textContent = `Tự động: Chuyển toàn bộ ${data.tab_count} tabs vào từng thư mục riêng`;
      }

      // Đặt chế độ auto mặc định
      document.querySelector('input[name="gdoc-mode"][value="auto"]').checked = true;
      gdocSingleTabSelector.style.display = "none";

      gdocPreviewBox.style.display = "block";

    } catch (err) {
      gdocLoading.style.display = "none";
      alert("Lỗi kết nối khi kiểm tra link: " + err.message);
    }
  }

  btnInspectGdoc.addEventListener("click", inspectGoogleDocUrl);
  gdocUrlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      inspectGoogleDocUrl();
    }
  });

  // Tự động kiểm tra khi paste URL
  gdocUrlInput.addEventListener("paste", () => {
    setTimeout(inspectGoogleDocUrl, 100);
  });

  // Chuyển đổi radio mode
  document.querySelectorAll('input[name="gdoc-mode"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      if (e.target.value === "single") {
        gdocSingleTabSelector.style.display = "block";
      } else {
        gdocSingleTabSelector.style.display = "none";
      }
    });
  });

  // Bắt đầu chuyển đổi Google Docs
  btnStartGdocConvert.addEventListener("click", async () => {
    const url = gdocUrlInput.value.trim();
    if (!url) return;

    const selectedMode = document.querySelector('input[name="gdoc-mode"]:checked').value;
    const selectedTabId = (selectedMode === "single") ? gdocTabSelect.value : null;

    progressSection.style.display = "block";
    resultsSection.style.display = "none";
    btnStartGdocConvert.disabled = true;

    progressBarFill.style.width = "25%";
    progressPercent.textContent = "25%";
    progressText.textContent = "Đang kết nối tới Google Docs và tải các trang...";

    let progressTimer = setInterval(() => {
      let currentWidth = parseInt(progressBarFill.style.width, 10);
      if (currentWidth < 85) {
        let next = currentWidth + 5;
        progressBarFill.style.width = next + "%";
        progressPercent.textContent = next + "%";
      }
    }, 500);

    try {
      const response = await fetch("/api/convert-gdoc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: url,
          tab_mode: selectedMode,
          tab_id: selectedTabId,
          dpi: parseInt(dpiSelect.value, 10),
        }),
      });

      clearInterval(progressTimer);

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.detail || errData.error || "Chuyển đổi thất bại");
      }

      const resultData = await response.json();

      progressBarFill.style.width = "100%";
      progressPercent.textContent = "100%";
      progressText.textContent = "Đã hoàn thành!";

      setTimeout(() => {
        progressSection.style.display = "none";
        renderGdocResults(resultData);
        btnStartGdocConvert.disabled = false;
      }, 500);

    } catch (err) {
      clearInterval(progressTimer);
      progressSection.style.display = "none";
      btnStartGdocConvert.disabled = false;
      alert("Đã xảy ra lỗi: " + err.message);
    }
  });

  // Hiển thị kết quả Google Docs theo thư mục
  function renderGdocResults(data) {
    resultsSection.style.display = "block";
    resultsList.innerHTML = "";
    currentBatchId = data.batch_id;

    resultsSummary.textContent = `Tài liệu: ${data.doc_title} | Tabs: ${data.total_tabs} | Tổng số trang ảnh: ${data.total_pages}`;

    if (data.has_outputs && currentBatchId) {
      btnDownloadAllZip.style.display = "inline-flex";
      btnDownloadAllZip.onclick = () => {
        window.location.href = `/api/download-batch-zip/${currentBatchId}`;
      };
    } else {
      btnDownloadAllZip.style.display = "none";
    }

    const card = document.createElement("div");
    card.className = "result-card success";

    let tabsHtml = "";
    if (data.tabs && data.tabs.length > 0) {
      data.tabs.forEach((tab) => {
        if (tab.error) {
          tabsHtml += `
            <div class="folder-block">
              <div class="folder-header" style="background: #fef2f2;">
                <div class="folder-title-area">
                  <span class="folder-icon">⚠️</span>
                  <span class="folder-title">${tab.folder_name}</span>
                  <span class="folder-badge" style="background: #fee2e2; color: #dc2626;">Lỗi</span>
                </div>
              </div>
              <div class="folder-content" style="color: #dc2626; font-size: 14px;">
                ${tab.error}
              </div>
            </div>
          `;
        } else {
          let imgsHtml = '<div class="output-gallery">';
          tab.output_files.forEach((out) => {
            imgsHtml += `
              <div class="output-item">
                <img src="${out.preview_url}" class="output-thumb" alt="${out.filename}" title="Nhấp để phóng to" data-preview="${out.preview_url}" data-name="${out.filename}">
                <div class="output-info">
                  <span class="output-name">${out.filename}</span>
                  <span class="output-meta">${formatBytes(out.size_bytes)}</span>
                  <a href="${out.download_url}" download class="btn btn-secondary btn-sm">Tải ảnh</a>
                </div>
              </div>
            `;
          });
          imgsHtml += '</div>';

          tabsHtml += `
            <div class="folder-block">
              <div class="folder-header">
                <div class="folder-title-area">
                  <span class="folder-icon">📁</span>
                  <span class="folder-title">${tab.folder_name}</span>
                  <span class="folder-badge">${tab.page_count} trang ảnh</span>
                </div>
                <button type="button" class="folder-toggle-btn">Thu gọn / Mở rộng</button>
              </div>
              <div class="folder-content">
                ${imgsHtml}
              </div>
            </div>
          `;
        }
      });
    }

    card.innerHTML = `
      <div class="result-card-header">
        <div>
          <div class="result-title">✅ Google Docs: ${data.doc_title}</div>
          <div class="result-msg">${data.message}</div>
        </div>
      </div>
      ${tabsHtml}
    `;

    resultsList.appendChild(card);

    // Xử lý sự kiện click thu gọn / mở rộng folder
    card.querySelectorAll(".folder-header").forEach((header) => {
      header.addEventListener("click", () => {
        const content = header.nextElementSibling;
        if (content.style.display === "none") {
          content.style.display = "block";
        } else {
          content.style.display = "none";
        }
      });
    });

    // Sự kiện phóng to ảnh
    card.querySelectorAll(".output-thumb").forEach((img) => {
      img.addEventListener("click", (e) => {
        e.stopPropagation();
        modalImg.src = img.dataset.preview;
        modalTitle.textContent = img.dataset.name;
        previewModal.style.display = "flex";
      });
    });

    resultsSection.scrollIntoView({ behavior: "smooth" });
  }

  // 2. Xử lý Drag & Drop và chọn file
  dropzone.addEventListener("click", () => fileInput.click());

  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("drag-over");
  });

  ["dragleave", "dragend"].forEach((type) => {
    dropzone.addEventListener(type, () => {
      dropzone.classList.remove("drag-over");
    });
  });

  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("drag-over");
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesSelected(e.dataTransfer.files);
    }
  });

  fileInput.addEventListener("change", (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFilesSelected(e.target.files);
    }
  });

  function handleFilesSelected(fileList) {
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      // Kiểm tra trùng lặp theo tên và kích thước
      const isDuplicate = selectedFiles.some(
        (f) => f.name === file.name && f.size === file.size
      );
      if (!isDuplicate) {
        selectedFiles.push(file);
      }
    }
    // Reset file input để có thể chọn lại cùng file nếu muốn
    fileInput.value = "";
    renderQueue();
  }

  function formatBytes(bytes) {
    if (bytes === 0) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  }

  function getBadgeClass(filename) {
    const ext = filename.split(".").pop().toLowerCase();
    if (["docx", "doc"].includes(ext)) return "badge-word";
    if (["txt"].includes(ext)) return "badge-txt";
    if (["pdf"].includes(ext)) return "badge-pdf";
    return "";
  }

  function renderQueue() {
    if (selectedFiles.length === 0) {
      queueSection.style.display = "none";
      return;
    }

    queueSection.style.display = "block";
    queueCount.textContent = selectedFiles.length;
    fileQueueList.innerHTML = "";

    selectedFiles.forEach((file, index) => {
      const ext = file.name.split(".").pop().toUpperCase();
      const item = document.createElement("div");
      item.className = "queue-item";
      item.innerHTML = `
        <div class="queue-item-info">
          <span class="file-badge ${getBadgeClass(file.name)}">${ext}</span>
          <span class="queue-item-name">${file.name}</span>
          <span class="queue-item-size">(${formatBytes(file.size)})</span>
        </div>
        <button class="queue-item-remove" title="Xóa khỏi danh sách" data-index="${index}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      `;

      item.querySelector(".queue-item-remove").addEventListener("click", (e) => {
        e.stopPropagation();
        selectedFiles.splice(index, 1);
        renderQueue();
      });

      fileQueueList.appendChild(item);
    });
  }

  btnClearQueue.addEventListener("click", () => {
    selectedFiles = [];
    renderQueue();
  });

  // 3. Thực hiện chuyển đổi file
  btnStartConvert.addEventListener("click", async () => {
    if (selectedFiles.length === 0) return;

    // Hiển thị thanh tiến trình
    progressSection.style.display = "block";
    resultsSection.style.display = "none";
    btnStartConvert.disabled = true;
    btnClearQueue.disabled = true;

    progressBarFill.style.width = "20%";
    progressPercent.textContent = "20%";
    progressText.textContent = `Đang tải lên và xử lý ${selectedFiles.length} file...`;

    const formData = new FormData();
    selectedFiles.forEach((file) => {
      formData.append("files", file);
    });
    formData.append("mode", modeSelect.value);
    formData.append("dpi", dpiSelect.value);

    // Mô phỏng tiến trình mượt mà
    let progressTimer = setInterval(() => {
      let currentWidth = parseInt(progressBarFill.style.width, 10);
      if (currentWidth < 85) {
        let next = currentWidth + 5;
        progressBarFill.style.width = next + "%";
        progressPercent.textContent = next + "%";
      }
    }, 400);

    try {
      const response = await fetch("/api/convert", {
        method: "POST",
        body: formData,
      });

      clearInterval(progressTimer);

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.detail || "Chuyển đổi thất bại");
      }

      const resultData = await response.json();

      progressBarFill.style.width = "100%";
      progressPercent.textContent = "100%";
      progressText.textContent = "Đã hoàn thành!";

      setTimeout(() => {
        progressSection.style.display = "none";
        renderResults(resultData);
        btnStartConvert.disabled = false;
        btnClearQueue.disabled = false;
      }, 500);

    } catch (err) {
      clearInterval(progressTimer);
      progressSection.style.display = "none";
      btnStartConvert.disabled = false;
      btnClearQueue.disabled = false;
      alert("Đã xảy ra lỗi: " + err.message);
    }
  });

  // 4. Hiển thị kết quả
  function renderResults(data) {
    resultsSection.style.display = "block";
    resultsList.innerHTML = "";
    currentBatchId = data.batch_id;

    resultsSummary.textContent = `Tổng cộng: ${data.total} file | Thành công: ${data.success_count} | Lỗi: ${data.error_count}`;

    // Hiển thị nút tải ZIP nếu có file kết quả
    if (data.has_outputs && currentBatchId) {
      btnDownloadAllZip.style.display = "inline-flex";
      btnDownloadAllZip.onclick = () => {
        window.location.href = `/api/download-batch-zip/${currentBatchId}`;
      };
    } else {
      btnDownloadAllZip.style.display = "none";
    }

    data.results.forEach((item) => {
      const card = document.createElement("div");
      card.className = `result-card ${item.success ? "success" : "error"}`;

      if (!item.success) {
        card.innerHTML = `
          <div class="result-card-header">
            <div>
              <div class="result-title">❌ ${item.original_name}</div>
              <div class="result-error-msg">${item.error || "Lỗi chuyển đổi không xác định"}</div>
            </div>
          </div>
        `;
      } else {
        let outputsHtml = "";
        if (item.output_files && item.output_files.length > 0) {
          outputsHtml = `<div class="output-gallery">`;
          item.output_files.forEach((out) => {
            if (out.is_image) {
              outputsHtml += `
                <div class="output-item">
                  <img src="${out.preview_url}" class="output-thumb" alt="${out.filename}" title="Nhấp để phóng to" data-preview="${out.preview_url}" data-name="${out.filename}">
                  <div class="output-info">
                    <span class="output-name">${out.filename}</span>
                    <span class="output-meta">${formatBytes(out.size_bytes)}</span>
                    <a href="${out.download_url}" download class="btn btn-secondary btn-sm">Tải ảnh</a>
                  </div>
                </div>
              `;
            } else {
              outputsHtml += `
                <div class="output-item" style="padding: 12px;">
                  <div class="output-info">
                    <span class="output-name">📄 ${out.filename}</span>
                    <span class="output-meta">${formatBytes(out.size_bytes)}</span>
                    <a href="${out.download_url}" download class="btn btn-primary btn-sm">Tải file Word</a>
                  </div>
                </div>
              `;
            }
          });
          outputsHtml += `</div>`;
        }

        card.innerHTML = `
          <div class="result-card-header">
            <div>
              <div class="result-title">✅ ${item.original_name}</div>
              <div class="result-msg">${item.message || "Chuyển đổi thành công"}</div>
            </div>
          </div>
          ${outputsHtml}
        `;
      }

      resultsList.appendChild(card);
    });

    // Thêm sự kiện click xem trước ảnh
    document.querySelectorAll(".output-thumb").forEach((img) => {
      img.addEventListener("click", () => {
        modalImg.src = img.dataset.preview;
        modalTitle.textContent = img.dataset.name;
        previewModal.style.display = "flex";
      });
    });

    // Cuộn xuống phần kết quả
    resultsSection.scrollIntoView({ behavior: "smooth" });
  }

  // 5. Modal xem trước ảnh
  modalClose.addEventListener("click", () => {
    previewModal.style.display = "none";
    modalImg.src = "";
  });

  previewModal.querySelector(".modal-backdrop").addEventListener("click", () => {
    previewModal.style.display = "none";
    modalImg.src = "";
  });

  // 6. Tính năng Cắt / Tách file PDF (Split PDF)
  // ========================================================

  // Phân tích cú pháp xem trước khoảng trang theo thời gian thực
  function updateRangePreview() {
    if (!pdfRangeInput || !rangePreviewList) return;
    const text = pdfRangeInput.value.trim();
    rangePreviewList.innerHTML = "";
    rangePreviewError.style.display = "none";
    rangePreviewError.textContent = "";

    if (!text) {
      rangePreviewList.innerHTML = `<span style="font-size: 13px; color: var(--text-muted);">Chưa có khoảng nào. Nhập các khoảng như: 3-15, 16-29, 30-43</span>`;
      return;
    }

    const lines = text.split("\n");
    const tokens = [];
    lines.forEach((line) => {
      const parts = line.split(/[,;]+/);
      parts.forEach((p) => {
        p = p.trim();
        if (p) tokens.push(p);
      });
    });

    const rangeRegex = /\b(\d+)\s*(?:-|–|—|\bto\b|\bđến\b)\s*(\d+)\b/i;
    const singleRegex = /\b(\d+)\b/;

    const parsedItems = [];
    let hasError = false;

    for (const token of tokens) {
      let start, end, label = "";
      const mRange = rangeRegex.exec(token);
      if (mRange) {
        start = parseInt(mRange[1], 10);
        end = parseInt(mRange[2], 10);
        if (start > end) {
          const tmp = start;
          start = end;
          end = tmp;
        }
        let rest = (token.slice(0, mRange.index) + " " + token.slice(mRange.index + mRange[0].length)).trim();
        rest = rest.replace(/[\/\\:\*\?"<>\|]/g, "_").trim();
        if (!["trang", "page", "p", "phần", "phan"].includes(rest.toLowerCase())) {
          label = rest;
        }
      } else {
        const mSingle = singleRegex.exec(token);
        if (mSingle) {
          start = end = parseInt(mSingle[1], 10);
          let rest = (token.slice(0, mSingle.index) + " " + token.slice(mSingle.index + mSingle[0].length)).trim();
          rest = rest.replace(/[\/\\:\*\?"<>\|]/g, "_").trim();
          if (!["trang", "page", "p", "phần", "phan"].includes(rest.toLowerCase())) {
            label = rest;
          }
        } else {
          continue;
        }
      }

      if (start < 1) {
        rangePreviewError.style.display = "block";
        rangePreviewError.textContent = `Khoảng "${token}": Trang bắt đầu phải từ trang 1 trở lên.`;
        hasError = true;
        break;
      }

      if (pdfTotalPages !== null) {
        if (start > pdfTotalPages) {
          rangePreviewError.style.display = "block";
          rangePreviewError.textContent = `Khoảng "${token}": Trang bắt đầu (${start}) vượt quá tổng số trang (${pdfTotalPages}).`;
          hasError = true;
          break;
        }
        if (end > pdfTotalPages) {
          rangePreviewError.style.display = "block";
          rangePreviewError.textContent = `Khoảng "${token}": Trang kết thúc (${end}) vượt quá tổng số trang (${pdfTotalPages}).`;
          hasError = true;
          break;
        }
      }

      const count = end - start + 1;
      parsedItems.push({ start, end, count, label, token });
    }

    if (hasError) return;

    if (parsedItems.length === 0) {
      rangePreviewList.innerHTML = `<span style="font-size: 13px; color: var(--text-muted);">Không tìm thấy khoảng trang hợp lệ.</span>`;
      return;
    }

    parsedItems.forEach((item) => {
      const pill = document.createElement("span");
      pill.className = "range-badge-pill";
      const labelText = item.label ? `<strong>${item.label}:</strong> ` : "";
      const rangeText = item.start === item.end ? `Trang ${item.start}` : `Trang ${item.start} → ${item.end}`;
      pill.innerHTML = `
        ${labelText}${rangeText}
        <span class="pill-pages">${item.count} trang</span>
      `;
      rangePreviewList.appendChild(pill);
    });
  }

  // Sự kiện nút mẫu ví dụ và xóa
  if (btnPresetRanges) {
    btnPresetRanges.addEventListener("click", () => {
      pdfRangeInput.value = "3-15\n16-29\n30-43";
      updateRangePreview();
    });
  }

  if (btnClearRanges) {
    btnClearRanges.addEventListener("click", () => {
      pdfRangeInput.value = "";
      updateRangePreview();
    });
  }

  if (pdfRangeInput) {
    pdfRangeInput.addEventListener("input", updateRangePreview);
  }

  // Chuyển đổi chế độ cắt PDF (ranges / all / fixed)
  document.querySelectorAll('input[name="pdf-split-mode"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      const val = e.target.value;
      if (val === "ranges") {
        pdfRangesContainer.style.display = "block";
        pdfFixedContainer.style.display = "none";
      } else if (val === "fixed") {
        pdfRangesContainer.style.display = "none";
        pdfFixedContainer.style.display = "block";
      } else {
        pdfRangesContainer.style.display = "none";
        pdfFixedContainer.style.display = "none";
      }
    });
  });

  // Kéo thả và chọn file PDF
  if (pdfDropzone && pdfFileInput) {
    pdfDropzone.addEventListener("click", () => pdfFileInput.click());

    pdfDropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      pdfDropzone.classList.add("drag-over");
    });

    ["dragleave", "dragend"].forEach((type) => {
      pdfDropzone.addEventListener(type, () => pdfDropzone.classList.remove("drag-over"));
    });

    pdfDropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      pdfDropzone.classList.remove("drag-over");
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handlePdfFileSelected(e.dataTransfer.files[0]);
      }
    });

    pdfFileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handlePdfFileSelected(e.target.files[0]);
      }
    });
  }

  function handlePdfFileSelected(file) {
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      alert("Vui lòng chọn file có định dạng PDF (.pdf).");
      return;
    }
    selectedPdfFile = file;
    pdfTotalPages = null;

    pdfDropzone.style.display = "none";
    pdfFileBox.style.display = "block";
    pdfSelectedName.textContent = file.name;
    pdfSelectedSize.textContent = formatBytes(file.size);
    pdfSelectedPages.style.display = "inline-block";
    pdfSelectedPages.textContent = "Đang kiểm tra số trang...";

    updateRangePreview();

    // Đọc số trang nhanh từ máy chủ (chỉ đọc metadata, không làm chậm giao diện)
    const formData = new FormData();
    formData.append("file", file);
    fetch("/api/pdf/info", {
      method: "POST",
      body: formData,
    })
      .then((res) => res.json())
      .then((data) => {
        if (data && data.success) {
          pdfTotalPages = data.page_count;
          pdfSelectedPages.textContent = `${data.page_count} trang`;
          updateRangePreview();
        } else {
          pdfSelectedPages.style.display = "none";
        }
      })
      .catch(() => {
        pdfSelectedPages.style.display = "none";
      });
  }

  if (btnPdfRemoveFile) {
    btnPdfRemoveFile.addEventListener("click", () => {
      selectedPdfFile = null;
      pdfTotalPages = null;
      if (pdfFileInput) pdfFileInput.value = "";
      pdfFileBox.style.display = "none";
      pdfDropzone.style.display = "block";
    });
  }

  // Thực hiện cắt file PDF với XHR Progress (hỗ trợ hiển thị % tải lên file lớn tới 1GB)
  if (btnStartPdfSplit) {
    btnStartPdfSplit.addEventListener("click", () => {
      if (!selectedPdfFile) {
        alert("Vui lòng chọn một file PDF cần cắt.");
        return;
      }

      const mode = document.querySelector('input[name="pdf-split-mode"]:checked').value;
      const rangeText = pdfRangeInput ? pdfRangeInput.value.trim() : "";
      const fixedCount = pdfFixedCount ? (parseInt(pdfFixedCount.value, 10) || 10) : 10;

      if (mode === "ranges" && !rangeText) {
        alert("Vui lòng nhập ít nhất một khoảng trang cần cắt (ví dụ: 3-15, 16-29, 30-43).");
        return;
      }

      // Khởi tạo thanh tiến trình
      progressSection.style.display = "block";
      resultsSection.style.display = "none";
      btnStartPdfSplit.disabled = true;

      progressBarFill.style.width = "5%";
      progressPercent.textContent = "5%";
      progressText.textContent = `Đang chuẩn bị tải lên file PDF (${formatBytes(selectedPdfFile.size)})...`;

      const formData = new FormData();
      formData.append("file", selectedPdfFile);
      formData.append("range_text", rangeText);
      formData.append("split_mode", mode);
      formData.append("fixed_count", fixedCount.toString());

      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/pdf/split", true);

      // Theo dõi tiến trình tải lên file thật (rất hữu ích khi file 500MB - 1GB)
      xhr.upload.addEventListener("progress", (evt) => {
        if (evt.lengthComputable) {
          const uploadPercent = Math.round((evt.loaded / evt.total) * 100);
          const barPercent = Math.min(85, Math.max(5, Math.round(uploadPercent * 0.85)));
          progressBarFill.style.width = barPercent + "%";
          progressPercent.textContent = `${barPercent}%`;
          progressText.textContent = `Đang tải lên file PDF: ${uploadPercent}% (${formatBytes(evt.loaded)} / ${formatBytes(evt.total)})...`;
        }
      });

      xhr.upload.addEventListener("load", () => {
        progressBarFill.style.width = "90%";
        progressPercent.textContent = "90%";
        progressText.textContent = "Đang xử lý cắt và trích xuất các khoảng trang PDF...";
      });

      xhr.onreadystatechange = () => {
        if (xhr.readyState === XMLHttpRequest.DONE) {
          btnStartPdfSplit.disabled = false;
          if (xhr.status === 200) {
            try {
              const data = JSON.parse(xhr.responseText);
              progressBarFill.style.width = "100%";
              progressPercent.textContent = "100%";
              progressText.textContent = "Đã hoàn thành!";

              setTimeout(() => {
                progressSection.style.display = "none";
                renderPdfResults(data);
              }, 400);
            } catch (err) {
              progressSection.style.display = "none";
              alert("Lỗi phân tích phản hồi từ máy chủ: " + err.message);
            }
          } else {
            progressSection.style.display = "none";
            try {
              const errData = JSON.parse(xhr.responseText);
              alert("Lỗi khi cắt PDF: " + (errData.detail || errData.error || "Không thể thực hiện."));
            } catch (e) {
              alert("Lỗi máy chủ (" + xhr.status + "): " + xhr.responseText);
            }
          }
        }
      };

      xhr.onerror = () => {
        progressSection.style.display = "none";
        btnStartPdfSplit.disabled = false;
        alert("Lỗi kết nối mạng khi tải lên file PDF.");
      };

      xhr.send(formData);
    });
  }

  // Hiển thị kết quả cắt file PDF
  function renderPdfResults(data) {
    resultsSection.style.display = "block";
    resultsList.innerHTML = "";
    currentBatchId = data.batch_id;

    resultsSummary.textContent = `File nguồn: ${data.original_name} (${data.total_pages} trang) | Đã cắt: ${data.split_count} file PDF`;

    if (data.has_outputs && currentBatchId) {
      btnDownloadAllZip.style.display = "inline-flex";
      btnDownloadAllZip.onclick = () => {
        window.location.href = `/api/download-batch-zip/${currentBatchId}`;
      };
    } else {
      btnDownloadAllZip.style.display = "none";
    }

    const card = document.createElement("div");
    card.className = "result-card success";

    let itemsHtml = '<div class="output-gallery">';
    data.items.forEach((it) => {
      const pageInfo = it.start_page === it.end_page 
        ? `Trang ${it.start_page}` 
        : `Trang ${it.start_page} - ${it.end_page} (${it.page_count} trang)`;

      itemsHtml += `
        <div class="output-item" style="padding: 14px; background: #fff;">
          <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 8px;">
            <span style="font-size: 26px;">📄</span>
            <div style="flex: 1; min-width: 0;">
              <span class="output-name" style="font-size: 13px; font-weight: 600; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${it.filename}">
                ${it.filename}
              </span>
              <span class="output-meta" style="color: #16a34a; font-weight: 600;">
                ${pageInfo}
              </span>
            </div>
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 8px; border-top: 1px solid #f1f5f9; padding-top: 8px;">
            <span class="output-meta">${formatBytes(it.size_bytes)}</span>
            <a href="${it.download_url}" download class="btn btn-primary btn-sm">Tải PDF</a>
          </div>
        </div>
      `;
    });
    itemsHtml += '</div>';

    card.innerHTML = `
      <div class="result-card-header">
        <div>
          <div class="result-title">✂️ Đã cắt PDF thành công: ${data.original_name}</div>
          <div class="result-msg">${data.message}</div>
        </div>
      </div>
      ${itemsHtml}
    `;

    resultsList.appendChild(card);
    resultsSection.scrollIntoView({ behavior: "smooth" });
  }

  // Khởi tạo xem trước khoảng trang mặc định
  updateRangePreview();

  // 6b. Tính năng Gỡ mật khẩu PDF (Unlock PDF)
  // ========================================================
  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function handleUnlockPdfFilesSelected(fileList) {
    let invalidCount = 0;
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      if (!file.name.toLowerCase().endsWith(".pdf")) {
        invalidCount++;
        continue;
      }
      const isDuplicate = selectedUnlockPdfFiles.some(
        (f) => f.name === file.name && f.size === file.size
      );
      if (!isDuplicate) {
        selectedUnlockPdfFiles.push(file);
      }
    }
    if (invalidCount > 0) {
      alert(`Đã bỏ qua ${invalidCount} file không phải định dạng PDF (.pdf).`);
    }
    if (pdfUnlockFileInput) pdfUnlockFileInput.value = "";
    renderUnlockPdfQueue();
  }

  function renderUnlockPdfQueue() {
    if (!pdfUnlockBox || !pdfUnlockDropzone) return;
    if (selectedUnlockPdfFiles.length === 0) {
      pdfUnlockBox.style.display = "none";
      pdfUnlockDropzone.style.display = "block";
      if (pdfUnlockCount) pdfUnlockCount.textContent = "0";
      if (pdfUnlockFileList) pdfUnlockFileList.innerHTML = "";
      return;
    }

    pdfUnlockDropzone.style.display = "none";
    pdfUnlockBox.style.display = "block";
    if (pdfUnlockCount) pdfUnlockCount.textContent = selectedUnlockPdfFiles.length.toString();
    if (!pdfUnlockFileList) return;

    pdfUnlockFileList.innerHTML = "";
    selectedUnlockPdfFiles.forEach((file, index) => {
      const item = document.createElement("div");
      item.className = "queue-item";
      item.innerHTML = `
        <div class="queue-item-info">
          <span class="file-badge badge-pdf">PDF</span>
          <span class="queue-item-name">${escapeHtml(file.name)}</span>
          <span class="queue-item-size">(${formatBytes(file.size)})</span>
        </div>
        <button type="button" class="queue-item-remove" title="Xóa khỏi danh sách" data-index="${index}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      `;

      item.querySelector(".queue-item-remove").addEventListener("click", (e) => {
        e.stopPropagation();
        selectedUnlockPdfFiles.splice(index, 1);
        renderUnlockPdfQueue();
      });

      pdfUnlockFileList.appendChild(item);
    });
  }

  if (pdfUnlockDropzone && pdfUnlockFileInput) {
    pdfUnlockDropzone.addEventListener("click", () => pdfUnlockFileInput.click());

    pdfUnlockDropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      pdfUnlockDropzone.classList.add("drag-over");
    });

    ["dragleave", "dragend"].forEach((type) => {
      pdfUnlockDropzone.addEventListener(type, () => pdfUnlockDropzone.classList.remove("drag-over"));
    });

    pdfUnlockDropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      pdfUnlockDropzone.classList.remove("drag-over");
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleUnlockPdfFilesSelected(e.dataTransfer.files);
      }
    });

    pdfUnlockFileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleUnlockPdfFilesSelected(e.target.files);
      }
    });
  }

  if (btnPdfUnlockAddMore && pdfUnlockFileInput) {
    btnPdfUnlockAddMore.addEventListener("click", () => pdfUnlockFileInput.click());
  }

  if (btnPdfUnlockClear) {
    btnPdfUnlockClear.addEventListener("click", () => {
      selectedUnlockPdfFiles = [];
      if (pdfUnlockPassword) pdfUnlockPassword.value = "";
      renderUnlockPdfQueue();
    });
  }

  if (btnTogglePdfPassword && pdfUnlockPassword) {
    btnTogglePdfPassword.addEventListener("click", () => {
      const isPassword = pdfUnlockPassword.type === "password";
      pdfUnlockPassword.type = isPassword ? "text" : "password";
      btnTogglePdfPassword.textContent = isPassword ? "Ẩn" : "Hiện";
    });
  }

  if (pdfUnlockPassword && btnStartPdfUnlock) {
    pdfUnlockPassword.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        btnStartPdfUnlock.click();
      }
    });
  }

  if (btnStartPdfUnlock) {
    btnStartPdfUnlock.addEventListener("click", () => {
      if (selectedUnlockPdfFiles.length === 0) {
        alert("Vui lòng chọn ít nhất một file PDF cần gỡ mật khẩu.");
        return;
      }

      const password = pdfUnlockPassword ? pdfUnlockPassword.value : "";

      progressSection.style.display = "block";
      resultsSection.style.display = "none";
      btnStartPdfUnlock.disabled = true;

      progressBarFill.style.width = "10%";
      progressPercent.textContent = "10%";
      progressText.textContent = `Đang tải lên ${selectedUnlockPdfFiles.length} file PDF để gỡ mật khẩu...`;

      const formData = new FormData();
      selectedUnlockPdfFiles.forEach((file) => {
        formData.append("files", file);
      });
      formData.append("password", password);

      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/pdf/unlock", true);

      xhr.upload.addEventListener("progress", (evt) => {
        if (evt.lengthComputable) {
          const uploadPercent = Math.round((evt.loaded / evt.total) * 100);
          const barPercent = Math.min(85, Math.max(10, Math.round(uploadPercent * 0.85)));
          progressBarFill.style.width = barPercent + "%";
          progressPercent.textContent = `${barPercent}%`;
          progressText.textContent = `Đang tải lên file PDF: ${uploadPercent}% (${formatBytes(evt.loaded)} / ${formatBytes(evt.total)})...`;
        }
      });

      xhr.upload.addEventListener("load", () => {
        progressBarFill.style.width = "90%";
        progressPercent.textContent = "90%";
        progressText.textContent = "Đang giải mã và loại bỏ mật khẩu PDF...";
      });

      xhr.onreadystatechange = () => {
        if (xhr.readyState === XMLHttpRequest.DONE) {
          btnStartPdfUnlock.disabled = false;
          if (xhr.status === 200) {
            try {
              const data = JSON.parse(xhr.responseText);
              progressBarFill.style.width = "100%";
              progressPercent.textContent = "100%";
              progressText.textContent = "Đã hoàn thành!";

              setTimeout(() => {
                progressSection.style.display = "none";
                renderPdfUnlockResults(data);
              }, 400);
            } catch (err) {
              progressSection.style.display = "none";
              alert("Lỗi phân tích phản hồi từ máy chủ: " + err.message);
            }
          } else {
            progressSection.style.display = "none";
            try {
              const errData = JSON.parse(xhr.responseText);
              alert("Lỗi khi gỡ mật khẩu PDF: " + (errData.detail || errData.error || "Không thể thực hiện."));
            } catch (e) {
              alert("Lỗi máy chủ (" + xhr.status + "): " + xhr.responseText);
            }
          }
        }
      };

      xhr.onerror = () => {
        progressSection.style.display = "none";
        btnStartPdfUnlock.disabled = false;
        alert("Lỗi kết nối mạng khi tải lên file PDF.");
      };

      xhr.send(formData);
    });
  }

  function renderPdfUnlockResults(data) {
    resultsSection.style.display = "block";
    resultsList.innerHTML = "";
    currentBatchId = data.batch_id;

    resultsSummary.textContent = `Tổng cộng: ${data.total} file PDF | Thành công: ${data.success_count} | Lỗi: ${data.error_count}`;

    if (data.has_outputs && currentBatchId) {
      btnDownloadAllZip.style.display = "inline-flex";
      btnDownloadAllZip.onclick = () => {
        window.location.href = `/api/download-batch-zip/${currentBatchId}`;
      };
    } else {
      btnDownloadAllZip.style.display = "none";
    }

    data.results.forEach((item) => {
      const card = document.createElement("div");
      card.className = `result-card ${item.success ? "success" : "error"}`;

      if (!item.success) {
        card.innerHTML = `
          <div class="result-card-header">
            <div>
              <div class="result-title">❌ ${escapeHtml(item.original_name)}</div>
              <div class="result-error-msg">${escapeHtml(item.error || "Không thể gỡ mật khẩu file PDF.")}</div>
            </div>
          </div>
        `;
      } else {
        const out = item.output_file;
        const outputHtml = out
          ? `
            <div class="output-gallery">
              <div class="output-item" style="padding: 14px; background: #fff;">
                <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 8px;">
                  <span style="font-size: 26px;">🔓</span>
                  <div style="flex: 1; min-width: 0;">
                    <span class="output-name" style="font-size: 13px; font-weight: 600; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(out.filename)}">
                      ${escapeHtml(out.filename)}
                    </span>
                    <span class="output-meta" style="color: #16a34a; font-weight: 600;">
                      ${out.page_count} trang
                    </span>
                  </div>
                </div>
                <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 8px; border-top: 1px solid #f1f5f9; padding-top: 8px;">
                  <span class="output-meta">${formatBytes(out.size_bytes)}</span>
                  <a href="${out.download_url}" download class="btn btn-primary btn-sm">Tải PDF đã mở khóa</a>
                </div>
              </div>
            </div>
          `
          : "";

        card.innerHTML = `
          <div class="result-card-header">
            <div>
              <div class="result-title">🔓 ${escapeHtml(item.original_name)}</div>
              <div class="result-msg">${escapeHtml(item.message || "Đã gỡ mật khẩu PDF thành công!")}</div>
            </div>
          </div>
          ${outputHtml}
        `;
      }

      resultsList.appendChild(card);
    });

    resultsSection.scrollIntoView({ behavior: "smooth" });
  }

  // 7. Mở thư mục output trên máy tính
  btnOpenFolder.addEventListener("click", async () => {
    try {
      const res = await fetch("/api/open-output-folder", { method: "POST" });
      const data = await res.json();
      if (!data.success) {
        alert("Không thể mở thư mục: " + data.message);
      }
    } catch (err) {
      alert("Lỗi kết nối tới máy chủ.");
    }
  });
});
