// ==========================================
// 1. データの正規化
// ==========================================
const volumes = morisadaIndex.map((item, vIdx) => {
	const volNum = vIdx + 1;
	const entries = (item.entry || []).map(([title, loc, origLoc], eIdx) => {
		const locArray = Array.isArray(loc) ? loc : [];
		const oLocArray = Array.isArray(origLoc) ? origLoc : [];
		return {
			id: `v${volNum}-e${eIdx + 1}`,
			volIndex: vIdx,
			volNum,
			volLabel: item.vol,
			entryIndex: eIdx,
			entryNum: eIdx + 1,
			title: String(title ?? ""),
			loc: locArray,
			locText: locArray.length > 0 ? locArray.join("/") : "-",
			oLoc: oLocArray,
			oLocText: oLocArray.length > 0 ? oLocArray.join("/") : "-",
		};
	});

	return {
		volIndex: vIdx,
		volNum,
		volLabel: item.vol,
		entries
	};
});

const SMALL_HIRAGANA_MAP = {
	"ぁ": "あ", "ぃ": "い", "ぅ": "う", "ぇ": "え", "ぉ": "お",
	"っ": "つ", "ゃ": "や", "ゅ": "ゆ", "ょ": "よ", "ゎ": "わ"
};
function normalizeHiragana(str) {
	// 1. NFD分解して結合濁点(U+3099)・結合半濁点(U+309A)を除去し、NFCに戻す
	// 2. 分離型の濁点(゛)・半濁点(゜)も除去する
	const withoutDakuten = str
		.normalize("NFD")
		.replace(/[\u3099\u309A]/g, "")
		.normalize("NFC")
		.replace(/[゛゜]/g, "");
	return withoutDakuten.replace(/[ぁぃぅぇぉっゃゅょゎ]/g, ch => SMALL_HIRAGANA_MAP[ch] ?? ch);
}

let prev = '';
sakuinFrame.forEach((str, i, arr) => {
	arr[i] = normalizeHiragana(str);
	if (arr[i] < prev)  console.log(`sequence error! ${prev} ${arr[i]}`);
	prev = arr[i];
});

const allEntries = volumes.flatMap(v => v.entries);

// ==========================================
// 2. アプリケーション状態
// ==========================================
const state = {
	selectedVolIndex: 0,
	selectedEntryId: allEntries[0]?.id ?? null,
	volViewMode: "grid", // "grid" | "list"
	searchQuery: "",
	indexKanaQuery: "",
	pageNumberQuery: ""
};

// ==========================================
// 3. DOM要素参照
// ==========================================
const searchInput = document.getElementById("searchInput");
const searchClear = document.getElementById("searchClear");
const indexKanaInput = document.getElementById("indexKanaInput");
const idxSearchClear = document.getElementById("idxSearchClear");
const pageNumberInput = document.getElementById("pageNumberInput");
const pageNumberClear = document.getElementById("pageNumberClear");
const statsLabel = document.getElementById("totalStatsLabel");
const volPaneTitle = document.getElementById("volPaneTitle");
const volContainer = document.getElementById("volContainer");
const entryPaneTitle = document.getElementById("entryPaneTitle");
const entryCountBadge = document.getElementById("entryCountBadge");
const entryContainer = document.getElementById("entryContainer");
const detailContainer = document.getElementById("detailContainer");
const detailPosLabel = document.getElementById("detailPosLabel");
const btnGrid = document.getElementById("btnGrid");
const btnList = document.getElementById("btnList");
const btnOpenHonkoku = document.getElementById("btnOpenHonkoku");
const btnOpenEiinbon = document.getElementById("btnOpenEiinbon");

// ==========================================
// 4. ユーティリティ
// ==========================================
function escapeHtml(str) {
	return String(str).replace(/[&<>"']/g, m => ({
		"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
	}[m]));
}

function highlightText(text, query) {
	const escaped = escapeHtml(text);
	if (!query) return escaped;
	const safeQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return escaped.replace(new RegExp(`(${safeQuery})`, "gi"), "<mark>$1</mark>");
}

function syncHash() {
	const current = allEntries.find(e => e.id === state.selectedEntryId);
	if (current) {
		history.replaceState(null, "", `#v=${current.volNum}&e=${current.entryNum}`);
	} else {
		const vol = volumes[state.selectedVolIndex];
		if (vol) {
			history.replaceState(null, "", `#v=${vol.volNum}`);
		}
	}
}

function loadFromHash() {
	if (volumes.length === 0) return;
	const params = new URLSearchParams(location.hash.replace(/^#/, ""));
	const v = parseInt(params.get("v"), 10);
	const e = parseInt(params.get("e"), 10);

	if (v >= 1 && v <= volumes.length) {
		state.selectedVolIndex = v - 1;
		const volEntries = volumes[v - 1].entries;
		if (volEntries.length > 0) {
			const target = volEntries.find(item => item.entryNum === e);
			state.selectedEntryId = target ? target.id : volEntries[0].id;
		} else {
			state.selectedEntryId = null;
		}
	}
}

// ページ入力フィールドのフォーマットチェック
function checkFormat(str) {
	let vol = 0;
	let page = 0;
	const m = str.normalize("NFKC").match(/^\s*([1-5])\s+([0-9]+)\s*$/);
	if (m) {
		vol = m[1];
		page = m[2];
	}
	return {vol, page};
}

function checkPageRange(vol, page) {
	const lb = mappingIndex[vol][0].startIdx;
	const ubx = mappingIndex[vol].length - 1;
	const ub = mappingIndex[vol][ubx].startIdx + mappingIndex[vol][ubx].idx.length - 1;
	const frameNo = pageToFrame(vol, page);
	if ((frameNo < lb) || (frameNo > ub)) {
		return 0;
	}
	return frameNo;
}

function setButtonLabel() {
	const vp = checkFormat(state.pageNumberQuery);
	if (vp.vol !== 0) {
		const frameNo = checkPageRange(vp.vol, vp.page);
		if (frameNo !== 0) {
			const frame = pageToFrame(vp.vol, vp.page);
			btnOpenEiinbon.innerHTML = `翻刻本${vp.vol}巻${frame}コマ目の最初の文字がある影印を開く`;
			return;
		}
	}
	btnOpenEiinbon.innerHTML = `影印本へのアプローチショット`;
}

// 翻刻本の巻番号とページ番号から影印本の巻番号とフレーム番号を返す
function convertHVPtoEVF(vol, page) {
	const frame = Math.floor(page / 2) + honkokubonURL[vol].offset;
	const bVol = mappingIndex[vol];		// 対象の巻番号から関連する影印本の巻群を取得
	const result = [];		// ページ内には、巻の最終フレームと次巻の1フレーム目があるケースがあるため、結果を配列化する。
	for (let i = 0; i < bVol.length; i++) {
		const cluster = bVol[i];
		if ((frame >= cluster.startIdx) && (frame <= cluster.limit)) {	// 対象となる影印本の巻か？
			const oFrame = cluster.idx[frame - cluster.startIdx];
			result.push({eiinbonVol: cluster.ovol, eiinbonFrame: oFrame});
		}
	}
	return result;
}

function pageToFrame(vol, page) {
	return Math.floor(page/2) + honkokubonFILE[vol].offset;
}

function openHonkokubonFileWithPage(vol, page) {
	if (LOCAL === 'yes') {
		window.open(`${honkokubonFILE[vol].file}#page=${pageToFrame(vol, page)}`);
	} else {
		window.open(`${honkokubonURL[vol].url}${pageToFrame(vol, page)}`);
	}
}

function openHonkokubonFileWithFrame(vol, frame, title = '') {
	if (LOCAL === 'yes') {
		window.open(`${honkokubonFILE[vol].file}#page=${frame}`, title);
	} else {
		window.open(`${honkokubonURL[vol].url}${frame}`, title);
	}
}

function openEiinbonFileWithFrame(vol, frame) {
	if (LOCAL === 'yes') {
		window.open(`${eiinbonFILE[vol]}#page=${frame}`);
	} else {
		window.open(`${eiinbonURL[vol]}${frame}`);
	}
}

// ==========================================
// 5. 描画関数
// ==========================================
function renderVolumes() {
	volPaneTitle.textContent = `巻一覧`;
	volContainer.innerHTML = "";

	if (volumes.length === 0) {
		volContainer.innerHTML = `<div class="empty-state">巻データがありません。</div>`;
		return;
	}

	const wrapper = document.createElement("div");
	wrapper.className = state.volViewMode === "grid" ? "vol-grid" : "vol-list";

	volumes.forEach(vol => {
		const isActive = vol.volIndex === state.selectedVolIndex && !state.searchQuery;
		const isEmpty = vol.entries.length === 0;
		const item = document.createElement("div");

		if (state.volViewMode === "grid") {
			item.className = `vol-grid-item ${isActive ? "active" : ""} ${isEmpty ? "empty" : ""}`;
			item.title = vol.volLabel;
			item.innerHTML = `
				<span class="count">${vol.volLabel.split(/\s/, 1)[0]}</span>
				<span class="num">${vol.volLabel.replace(/^\s*\S+\s*/, "")}</span>
				<span class="count">${isEmpty ? "欠/0" : `${vol.entries.length}件`}</span>
			`;
		} else {
			item.className = `vol-list-item ${isActive ? "active" : ""}`;
			item.innerHTML = `
				<span>${escapeHtml(vol.volLabel)}</span>
				<span class="badge">${isEmpty ? "0件" : `${vol.entries.length}件`}</span>
			`;
		}

		item.addEventListener("click", () => {
			state.searchQuery = "";
			searchInput.value = "";
			searchClear.style.display = "none";
			state.selectedVolIndex = vol.volIndex;
			state.selectedEntryId = vol.entries[0]?.id ?? null;
			updateAll();
		});

		wrapper.appendChild(item);
	});

	volContainer.appendChild(wrapper);
}

function renderEntries() {
	const query = state.searchQuery.trim();
	let list = [];

	if (query) {
		const lower = query.toLowerCase();
		list = allEntries.filter(e =>
			e.title.toLowerCase().includes(lower)
		);
		entryPaneTitle.textContent = `検索結果: "${query}"`;
	} else {
		const vol = volumes[state.selectedVolIndex];
		if (!vol) {
			entryContainer.innerHTML = "";
			return;
		}
		list = vol.entries;
		entryPaneTitle.textContent = vol.volLabel;
	}

	entryCountBadge.textContent = `${list.length}件`;
	entryContainer.innerHTML = "";

	if (list.length === 0) {
		const msg = query
			? "該当する項目がありません。"
			: "この巻は欠巻です。";
		entryContainer.innerHTML = `<div class="empty-state">${msg}</div>`;
		return;
	}

	const listEl = document.createElement("div");
	listEl.className = "entry-list";

	list.forEach(itemData => {
		const isActive = itemData.id === state.selectedEntryId;
		const item = document.createElement("div");
		item.className = `entry-item ${isActive ? "active" : ""}`;
		item.dataset.id = itemData.id;

		const prefix = query ? `第${itemData.volNum}巻 #${itemData.entryNum}` : `#${itemData.entryNum}`;

		let lt = itemData.locText.split('/');
		if (lt.length > 1) {
			lt = lt.join('巻') + '頁';
		} else {
			lt = lt[0];
		}

		let olt = itemData.oLocText.split('/');
		if (olt.length > 1) {
			olt = olt.join('巻') + 'コマ';
		} else {
			olt = olt[0];
		}

		item.innerHTML = `
			<div class="entry-item-top">
				<span class="entry-no">${prefix}</span>
				<span class="entry-title">${highlightText(itemData.title, query)}</span>
			</div>
			<div class="entry-meta">翻刻: <a href="javascript:openHonkokubonFileWithPage(${itemData.loc})">${highlightText(lt, query)}</a></div>
			<div class="entry-meta">影印: <a href="javascript:openEiinbonFileWithFrame(${itemData.oLoc})">${highlightText(olt, query)}</a></div>
		`;

		item.addEventListener("click", () => {
			state.selectedVolIndex = itemData.volIndex;
			state.selectedEntryId = itemData.id;
			updateAll(false);
		});

		listEl.appendChild(item);
	});

	entryContainer.appendChild(listEl);
}

function updateAll(scrollIntoView = true) {
	statsLabel.textContent = `全${volumes.length}巻 / 総計 ${allEntries.length} 項目`;
	renderVolumes();
	renderEntries();
	syncHash();

	if (scrollIntoView) {
		const activeEl = entryContainer.querySelector(".entry-item.active");
		if (activeEl) {
			activeEl.scrollIntoView({ block: "nearest" });
		}
	}
}

// ==========================================
// 6. イベントリスナー設定
// ==========================================
btnGrid.addEventListener("click", () => {
	state.volViewMode = "grid";
	btnGrid.classList.add("active");
	btnList.classList.remove("active");
	renderVolumes();
});

btnList.addEventListener("click", () => {
	state.volViewMode = "list";
	btnList.classList.add("active");
	btnGrid.classList.remove("active");
	renderVolumes();
});

// 目次横断検索用フィールド
searchInput.addEventListener("input", (e) => {
	state.searchQuery = e.target.value;
	searchClear.style.display = state.searchQuery ? "block" : "none";
	renderVolumes();
	renderEntries();
});

// 目次横断検索用フィールドのクリアボタン
searchClear.addEventListener("click", () => {
	state.searchQuery = "";
	searchInput.value = "";
	searchClear.style.display = "none";
	updateAll();
	searchInput.select();
});

// 索引検索フィールド
indexKanaInput.addEventListener("keydown", (e) => {
	if (e.key === "Enter") {
		const target = normalizeHiragana(state.indexKanaQuery);
		let idx = sakuinFrame.length - 1;
		while(sakuinFrame[idx] > target)  idx--;
		openHonkokubonFileWithFrame(5, idx+sakuinOffset, '索引');
	}
});
indexKanaInput.addEventListener("input", (e) => {
	state.indexKanaQuery = e.target.value;
	idxSearchClear.style.display = state.indexKanaQuery ? "block" : "none";
});

// 索引検索フィールドのクリアボタン
idxSearchClear.addEventListener("click", () => {
	state.searchQuery = "";
	indexKanaInput.value = "";
	idxSearchClear.style.display = "none";
	indexKanaInput.select();
});

// ページ指定フィールド
pageNumberInput.addEventListener("input", (e) => {
	state.pageNumberQuery = e.target.value;
	pageNumberClear.style.display = state.pageNumberQuery ? "block" : "none";
	setButtonLabel();
});
// ページ指定フィールドのクリアボタン
pageNumberClear.addEventListener("click", () => {
	state.pageNumberQuery = "";
	pageNumberInput.value = "";
	pageNumberClear.style.display = "none";
	setButtonLabel();
	pageNumberInput.select();
});

// 翻刻版書籍を開くボタン
btnOpenHonkoku.addEventListener("click", () => {
	const vp = checkFormat(state.pageNumberQuery);
	const vol = vp.vol;
	if (vol === 0) {
		alert('翻刻版書籍の巻番号とページ番号を空白で区切って入力してください。');
		pageNumberInput.select();
		return;
	}
	const page = vp.page;
	const frameNo = checkPageRange(vol, page);
	if (frameNo === 0) {
		alert('Page range error!');
		pageNumberInput.select();
		return;
	}
	openHonkokubonFileWithFrame(vol, frameNo);
});

// 影印書籍を開くボタン
btnOpenEiinbon.addEventListener("click", () => {
	const vp = checkFormat(state.pageNumberQuery);
	const eiinInfo = convertHVPtoEVF(vp.vol, vp.page);
	if ((eiinInfo.length > 1) && (vp.page % 2 === 1)) {
		openEiinbonFileWithFrame(eiinInfo[1].eiinbonVol, eiinInfo[1].eiinbonFrame);
	} else {
		openEiinbonFileWithFrame(eiinInfo[0].eiinbonVol, eiinInfo[0].eiinbonFrame);
	}
});

document.addEventListener("keydown", (e) => {
	if (e.key === "/" && document.activeElement !== searchInput) {
		e.preventDefault();
		searchInput.focus();
	} else if (e.key === "Escape" && document.activeElement === searchInput) {
		searchInput.blur();
	} else if (document.activeElement !== searchInput && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
		if (allEntries.length === 0) return;
		e.preventDefault();
		const idx = allEntries.findIndex(item => item.id === state.selectedEntryId);
		const baseIdx = idx >= 0 ? idx : 0;
		const nextIdx = e.key === "ArrowDown" ? baseIdx + 1 : baseIdx - 1;
		if (nextIdx >= 0 && nextIdx < allEntries.length) {
			const target = allEntries[nextIdx];
			state.selectedVolIndex = target.volIndex;
			state.selectedEntryId = target.id;
			updateAll();
		}
	}
});


// ==========================================
// 7. ペイン幅・高さリサイズ
// ==========================================
(function initPaneSplitter() {
    const panesEl = document.querySelector(".panes");
    const splitterEl = document.getElementById("paneSplitter");
    if (!panesEl || !splitterEl) return;

    const STORAGE_KEY_H = "morisada_pane_ratio_h";
    const STORAGE_KEY_V = "morisada_pane_ratio_v";

    const MIN_LEFT_WIDTH = 120;
    const MIN_RIGHT_WIDTH = 120;
    const MIN_TOP_HEIGHT = 100;
    const MIN_BOTTOM_HEIGHT = 100;
    const SPLITTER_SIZE = 6;

    let isDragging = false;
    let dragVertical = false;

    let startX = 0;
    let startY = 0;
    let startWidth = 0;
    let startHeight = 0;

    // レイアウト判定
    function isVerticalMode() {
        return window.matchMedia("(max-width: 768px)").matches;
    }

    // 保存比率の取得
    function getSavedRatio(key) {
        const value = parseFloat(localStorage.getItem(key));
        return Number.isFinite(value) && value >= 0.05 && value <= 0.95
            ? value : 0.5;
    }

    // 保存比率の適用
    function applySavedRatio() {
        panesEl.style.setProperty(
            "--left-pane-ratio",
            getSavedRatio(STORAGE_KEY_H)
        );

        panesEl.style.setProperty(
            "--top-pane-ratio",
            getSavedRatio(STORAGE_KEY_V)
        );
    }

    // ドラッグ開始
    splitterEl.addEventListener("pointerdown", (e) => {
        dragVertical = isVerticalMode();
        isDragging = true;

        const firstPane = panesEl.querySelector(".pane");
        const rect = panesEl.getBoundingClientRect();

        startX = e.clientX;
        startY = e.clientY;

        if (dragVertical) {
            startHeight = firstPane
                ? firstPane.getBoundingClientRect().height
                : (rect.height - SPLITTER_SIZE) / 2;
        } else {
            startWidth = firstPane
                ? firstPane.getBoundingClientRect().width
                : (rect.width - SPLITTER_SIZE) / 2;
        }

        splitterEl.classList.add("is-dragging");
        document.body.classList.add("is-resizing-panes");

        splitterEl.setPointerCapture(e.pointerId);
    });

    // ドラッグ中
    splitterEl.addEventListener("pointermove", (e) => {
        if (!isDragging) return;

        const rect = panesEl.getBoundingClientRect();

        if (dragVertical) {
            const available = Math.max(1, rect.height - SPLITTER_SIZE);
            const maxTop = Math.max(
                MIN_TOP_HEIGHT,
                available - MIN_BOTTOM_HEIGHT
            );

            const nextHeight = Math.min(
                Math.max(
                    startHeight + (e.clientY - startY),
                    MIN_TOP_HEIGHT
                ),
                maxTop
            );

            const ratio = nextHeight / available;

            panesEl.style.setProperty(
                "--top-pane-ratio",
                ratio.toFixed(4)
            );

        } else {
            const available = Math.max(1, rect.width - SPLITTER_SIZE);
            const maxLeft = Math.max(
                MIN_LEFT_WIDTH,
                available - MIN_RIGHT_WIDTH
            );

            const nextWidth = Math.min(
                Math.max(
                    startWidth + (e.clientX - startX),
                    MIN_LEFT_WIDTH
                ),
                maxLeft
            );

            const ratio = nextWidth / available;

            panesEl.style.setProperty(
                "--left-pane-ratio",
                ratio.toFixed(4)
            );
        }
    });

    // ドラッグ終了
    function finishDrag() {
        if (!isDragging) return;

        isDragging = false;

        const key = dragVertical ? STORAGE_KEY_V : STORAGE_KEY_H;
        const property = dragVertical
            ? "--top-pane-ratio"
            : "--left-pane-ratio";

        const ratio = panesEl.style.getPropertyValue(property);

        if (ratio) {
            localStorage.setItem(key, ratio);
        }

        splitterEl.classList.remove("is-dragging");
        document.body.classList.remove("is-resizing-panes");
    }

    splitterEl.addEventListener("pointerup", finishDrag);
    splitterEl.addEventListener("pointercancel", finishDrag);

    // ダブルクリックで現在の方向を50:50にリセット
    splitterEl.addEventListener("dblclick", () => {
        const vertical = isVerticalMode();
        const key = vertical ? STORAGE_KEY_V : STORAGE_KEY_H;
        const property = vertical
            ? "--top-pane-ratio"
            : "--left-pane-ratio";

        localStorage.removeItem(key);
        panesEl.style.setProperty(property, "0.5");
    });

    applySavedRatio();

})();

// ==========================================
// 8. 初期化
// ==========================================
const urlParams = new URLSearchParams(window.location.search);
window.LOCAL = urlParams.get("local") ?? "";

loadFromHash();
updateAll();
