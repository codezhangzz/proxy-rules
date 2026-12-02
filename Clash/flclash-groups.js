// FlClash 扩展脚本：按国家/地区精简分组 + 对称命名 + 单 Tab 兼具「自动选优」与「手动指定防断」
//
// 核心行为：
//   * 命名对称（以美国为例）：
//     - 「🇺🇸 美国」（select，可见 Tab）：内含「🇺🇸 美国·自动」和美国全部单节点。
//     - 「🇺🇸 美国·自动」（url-test，hidden: true）：按延迟自动选美国内最快节点。
//     - 「🇺🇸 美国·防断」（fallback，hidden: true）：主入口和规则引用它；平时死锁你在「🇺🇸 美国」Tab
//       选的节点不随延迟乱跳，只有该节点测活挂掉时自动切到「🇺🇸 美国·自动」兜底，恢复后自动切回。
//   * Tab 数量压到最少：
//     - 彻底移除订阅自带的多余分组（原规则里指向它们的条目自动重定向到主入口，规则照常生效、
//       直连/拦截规则原样保留），规则模式与全局模式都不会再冒出机场原有杂组。
//     - 顶部 Tab 顺序：主入口 → 各国家/地区 Tab →（「🏳️ 其他地区」如有）→「🌐 全部节点」（单节点总表）。
//     - 全局模式「GLOBAL」设为 hidden: true（规则模式下不显示 Tab），默认指向主入口跟着规则走。
//   * 防真实 IP 泄露（ANTI_LEAK = true 时生效，需关闭 FlClash 客户端「覆写 DNS」避免被覆盖）：
//     - 关闭 IPv6（ipv6: false + dns.ipv6: false），避免本地原生 IPv6 直连泄露。
//     - DNS 使用 fake-ip + respect-rules + DoH 远端解析，国内/私有/直连/节点域名走国内 UDP DNS（223.5.5.5 / 119.29.29.29）。
//     - 开启 HTTP/TLS 域名嗅探，并为订阅中的 IP-CIDR/IP-CIDR6 规则自动补全 no-resolve（不动 GEOIP 和 QUIC）。
//   * 不写死节点名，按名称里的国旗 emoji、中英文国家名、ISO 代码归类；公告/流量节点自动过滤。
//   * 自定义规则集中在「自定义配置区」，排在订阅规则前面。
//
// 用法：
//   配置 → 点开要用的订阅 → 编辑 → 扩展模式选「脚本模式」
//   → 粘贴本文件全部内容 → 保存 → 应用配置

function main(config) {
  var TEST_URL = 'https://www.gstatic.com/generate_204';
  var INTERVAL = 180;          // url-test 自动测速间隔（秒）
  var FALLBACK_INTERVAL = 60;  // fallback 防断健康检查间隔（秒，lazy: true 仅在使用时探测）
  var ANTI_LEAK = true;        // 防泄露开关：关 IPv6 + 防 DNS 泄露 + 域名嗅探 + IP-CIDR 补 no-resolve

  // 机场塞在节点列表里的公告/流量信息节点，不参与分组
  var SKIP = /剩余流量|套餐|到期|重置|订阅|超时请|官网|客服/;

  var proxies = (config && config.proxies) || [];
  var names = [];
  for (var i = 0; i < proxies.length; i++) {
    var n = proxies[i] && proxies[i].name;
    if (typeof n !== 'string' || !n) continue;
    if (SKIP.test(n)) continue;
    names.push(n);
  }
  if (names.length === 0) return config;

  var groups = (config['proxy-groups'] || []).slice();
  // 订阅原始规则另存一份，只用来识别规则指向的入口组，免得自定义规则干扰判断
  var profileRules = (config.rules || []).slice();

  var regions = [
    { name: '🇭🇰 香港', pattern: '🇭🇰|香港|hong\\s?kong|\\bhk\\b|\\bhkg\\b' },
    { name: '🇹🇼 台湾', pattern: '🇹🇼|台湾|台灣|taiwan|\\btw\\b|\\btwn\\b' },
    { name: '🇯🇵 日本', pattern: '🇯🇵|日本|japan|\\bjp\\b|\\bjpn\\b|东京|東京|大阪|埼玉|樱花|櫻花|软银|軟銀' },
    { name: '🇺🇸 美国', pattern: '🇺🇸|美国|美國|united\\s?states|\\bus\\b|\\busa\\b|洛杉矶|洛杉磯|圣何塞|聖何塞|西雅图|西雅圖|纽约|紐約|芝加哥|达拉斯|凤凰城|鳳凰城|盐湖城|鹽湖城|硅谷|矽谷' },
    { name: '🇰🇷 韩国', pattern: '🇰🇷|韩国|韓國|韩|korea|\\bkr\\b|\\bkor\\b|首尔|首爾' },
    { name: '🇸🇬 新加坡', pattern: '🇸🇬|新加坡|singapore|\\bsg\\b|\\bsgp\\b|狮城|獅城' },
    { name: '🇲🇴 澳门', pattern: '🇲🇴|澳门|澳門|macau|macao|\\bmo\\b' },
    { name: '🇹🇭 泰国', pattern: '🇹🇭|泰国|泰國|thailand|\\bth\\b|曼谷' },
    { name: '🇩🇪 德国', pattern: '🇩🇪|德国|德國|germany|\\bde\\b|法兰克福|法蘭克福' },
    { name: '🇫🇷 法国', pattern: '🇫🇷|法国|法國|france|\\bfr\\b|巴黎' },
    { name: '🇳🇱 荷兰', pattern: '🇳🇱|荷兰|荷蘭|netherlands|\\bnl\\b|阿姆斯特丹' },
    { name: '🇬🇧 英国', pattern: '🇬🇧|英国|英國|united\\s?kingdom|\\buk\\b|\\bgb\\b|伦敦|倫敦' },
    { name: '🇲🇾 马来西亚', pattern: '🇲🇾|马来西亚|馬來西亞|malaysia|\\bmy\\b|吉隆坡' },
    { name: '🇵🇭 菲律宾', pattern: '🇵🇭|菲律宾|菲律賓|philippines|\\bph\\b|马尼拉|馬尼拉' },
    { name: '🇻🇳 越南', pattern: '🇻🇳|越南|vietnam|\\bvn\\b|胡志明' },
    { name: '🇮🇩 印尼', pattern: '🇮🇩|印度尼西亚|印度尼西亞|印尼|indonesia|\\bid\\b|雅加达|雅加達' },
    { name: '🇮🇳 印度', pattern: '🇮🇳|印度(?!尼西亚|尼西亞)|india|孟买|孟買' },
    { name: '🇦🇺 澳大利亚', pattern: '🇦🇺|澳大利亚|澳洲|australia|\\bau\\b|悉尼|雪梨|墨尔本|墨爾本' },
    { name: '🇨🇦 加拿大', pattern: '🇨🇦|加拿大|canada|\\bca\\b|多伦多|多倫多|温哥华|溫哥華' },
    { name: '🇷🇺 俄罗斯', pattern: '🇷🇺|俄罗斯|俄羅斯|russia|\\bru\\b|莫斯科' },
    { name: '🇹🇷 土耳其', pattern: '🇹🇷|土耳其|turkey|\\btr\\b|伊斯坦布尔' },
    { name: '🇦🇪 阿联酋', pattern: '🇦🇪|阿联酋|阿聯酋|迪拜|emirates|\\bae\\b' },
    { name: '🇧🇷 巴西', pattern: '🇧🇷|巴西|brazil|\\bbr\\b' },
    { name: '🇦🇷 阿根廷', pattern: '🇦🇷|阿根廷|argentina|\\bar\\b' }
  ];

  var compiled = [];
  for (var r = 0; r < regions.length; r++) {
    compiled.push(new RegExp(regions[r].pattern, 'i'));
  }

  var buckets = [];
  var others = [];
  for (var b = 0; b < regions.length; b++) buckets.push([]);
  for (var k = 0; k < names.length; k++) {
    var hit = -1;
    for (var c = 0; c < compiled.length; c++) {
      if (compiled[c].test(names[k])) { hit = c; break; }
    }
    if (hit >= 0) buckets[hit].push(names[k]);
    else others.push(names[k]);
  }

  // ================= 自定义配置区（以后只改这一段）=================
  // 1) 普通规则：按顺序插在订阅规则前面，所以优先命中。
  //    目标可以写 DIRECT / REJECT、某个节点全名、或某个代理组名。
  //    示例默认注释掉，去掉行首的 // 才生效。
  var MY_RULES = [
    // —— 当前在用的 ——
    'DOMAIN-SUFFIX,cn.bing.com,DIRECT',
    // 微信及全部微信小程序直连（覆盖安卓主身/分身及电脑端小程序，避免冷门 .com 小程序走代理超时）
    'PROCESS-NAME,com.tencent.mm,DIRECT',
    'PROCESS-NAME,WeChatAppEx.exe,DIRECT',

    // —— 直连 ——
    // 'DOMAIN-SUFFIX,example.com,DIRECT',
    // 'DOMAIN,foo.example.net,DIRECT',
    // 'DOMAIN-KEYWORD,ads,DIRECT',
    // 'IP-CIDR,192.168.50.0/24,DIRECT,no-resolve',
    // 'PROCESS-NAME,com.ss.android.ugc.aweme,DIRECT', // 需要时可按包名放行其他国产 App

    // —— 走指定节点：写节点全名，机场改名后就失效，慎用 ——
    // 'DOMAIN-SUFFIX,example.org,香港HKT|动态家宽1',

    // —— 走指定代理组：「·防断」会优先走对应 Tab 里选的节点，挂了自动兜底 ——
    // 'DOMAIN-SUFFIX,openai.com,🇺🇸 美国·防断',
    // 'DOMAIN-SUFFIX,netflix.com,🇸🇬 新加坡·防断',
    // 'DOMAIN-SUFFIX,github.com,🌐 自动选择',
  ];

  // 2) 引用地区组的规则：组名从 regions 表按序号取，不用手写，改名自动跟随。
  //    regions[1] = 表格第 2 项（台湾）；往它前面插新地区时索引要跟着改。
  //    该地区没有节点时整组规则跳过，免得引用不存在的组导致配置校验失败。
  var myGroup = regions[1].name + '·防断';
  // 该分类下的「自动」组（url-test，选延迟最低）：组名同样由 regions 派生，不用手写。
  // var myAutoGroup = regions[1].name + '·自动';
  var myGroupRules = buckets[1].length > 0
    ? [
        // 'DOMAIN-SUFFIX,google.com,' + myGroup,
        // 'DOMAIN-SUFFIX,google.com.hk,' + myGroup,
        // 想走类别下的「自动选择」时，把目标换成 myAutoGroup，例如：
        // 'DOMAIN-SUFFIX,example.net,' + myAutoGroup
      ]
    : [];
  // ================= 自定义配置区结束 =================

  var AUTO = '🌐 自动选择';
  var ALL = '🌐 全部节点';
  var OTHER = '🏳️ 其他地区';

  var buildAuto = function (name, members) {
    return {
      name: name,
      type: 'url-test',
      proxies: members,
      url: TEST_URL,
      interval: INTERVAL,
      tolerance: 50,
      lazy: true,
      hidden: true
    };
  };

  var buildFallback = function (name, members) {
    return {
      name: name,
      type: 'fallback',
      proxies: members,
      url: TEST_URL,
      interval: FALLBACK_INTERVAL,
      lazy: true,
      hidden: true
    };
  };

  // 收集将要生成的保留组名，避免与主入口重名
  var reserved = { GLOBAL: true };
  reserved[AUTO] = true;
  reserved[ALL] = true;
  reserved[OTHER] = true;
  reserved[OTHER + '·自动'] = true;
  reserved[OTHER + '·防断'] = true;
  for (var rs = 0; rs < regions.length; rs++) {
    reserved[regions[rs].name] = true;
    reserved[regions[rs].name + '·自动'] = true;
    reserved[regions[rs].name + '·防断'] = true;
  }

  // 找出订阅规则里命中次数最多的 select 组作为主入口名（如 订阅名·Link / 主代理）
  var oldGroupNames = {};
  for (var g1 = 0; g1 < groups.length; g1++) oldGroupNames[groups[g1].name] = true;

  var hits = {};
  for (var ri = 0; ri < profileRules.length; ri++) {
    if (typeof profileRules[ri] !== 'string') continue;
    var parts = profileRules[ri].split(',');
    for (var pi = 1; pi < parts.length; pi++) {
      var t = parts[pi].replace(/^\s+|\s+$/g, '');
      if (t && t !== 'no-resolve' && oldGroupNames[t]) {
        hits[t] = (hits[t] || 0) + 1;
      }
    }
  }

  var mainName = null;
  var best = 0;
  for (var g2 = 0; g2 < groups.length; g2++) {
    var g = groups[g2];
    if (g.type !== 'select') continue;
    var h = hits[g.name] || 0;
    if (h > best) { best = h; mainName = g.name; }
  }
  var hadMainGroup = mainName !== null;
  if (!mainName || reserved[mainName]) mainName = '🚀 节点选择';

  // 将订阅原规则中指向「订阅自带分组」的目标统一重定向到主入口，
  // DIRECT / REJECT 与节点全名保持不变，从而安全删除所有冗余原分组。
  // 开启 ANTI_LEAK 时，顺便给 IP-CIDR / IP-CIDR6 规则补上 no-resolve 避免触发本地 DNS 解析（不动 GEOIP）。
  var rewrittenProfileRules = [];
  for (var rw = 0; rw < profileRules.length; rw++) {
    var rule = profileRules[rw];
    if (typeof rule !== 'string') {
      rewrittenProfileRules.push(rule);
      continue;
    }
    var rParts = rule.split(',');
    if (rParts.length >= 2) {
      var ruleType = rParts[0].replace(/^\s+|\s+$/g, '').toUpperCase();
      var last = rParts[rParts.length - 1].replace(/^\s+|\s+$/g, '').toLowerCase();
      var hasNoResolve = last === 'no-resolve' && rParts.length >= 3;
      var tIdx = hasNoResolve ? rParts.length - 2 : rParts.length - 1;
      var target = rParts[tIdx].replace(/^\s+|\s+$/g, '');
      var changed = false;
      if (oldGroupNames[target]) {
        rParts[tIdx] = mainName;
        changed = true;
      }
      if (ANTI_LEAK && !hasNoResolve && (ruleType === 'IP-CIDR' || ruleType === 'IP-CIDR6')) {
        rParts.push('no-resolve');
        changed = true;
      }
      if (changed) rule = rParts.join(',');
    }
    rewrittenProfileRules.push(rule);
  }

  // 合并顺序：MY_RULES → 地区组规则 →（防泄露国内直连 DNS 放行）→ 重定向后的订阅原规则 → GEOSITE,cn 兜底 → MATCH
  var antiLeakDnsRules = ANTI_LEAK
    ? [
        'IP-CIDR,223.5.5.5/32,DIRECT,no-resolve',
        'IP-CIDR,119.29.29.29/32,DIRECT,no-resolve'
      ]
    : [];
  var rules = MY_RULES.concat(myGroupRules, antiLeakDnsRules, rewrittenProfileRules);
  if (!hadMainGroup) {
    var replaced = false;
    for (var mi = rules.length - 1; mi >= 0; mi--) {
      if (typeof rules[mi] === 'string' && /^\s*MATCH\s*,/i.test(rules[mi])) {
        rules[mi] = 'MATCH,' + mainName;
        replaced = true;
        break;
      }
    }
    if (!replaced) rules.push('MATCH,' + mainName);
  }
  // 补上 GEOSITE,cn,DIRECT（插在 GEOIP,CN / MATCH 之前，避免订阅国内规则残缺导致常见国内域名走代理）
  var hasGeositeCn = false;
  var cnInsertIdx = rules.length;
  for (var gi = 0; gi < rules.length; gi++) {
    if (typeof rules[gi] !== 'string') continue;
    if (/^\s*GEOSITE\s*,\s*cn\s*,/i.test(rules[gi])) { hasGeositeCn = true; break; }
    if (cnInsertIdx === rules.length && (/^\s*GEOIP\s*,\s*cn\s*,/i.test(rules[gi]) || /^\s*MATCH\s*,/i.test(rules[gi]))) {
      cnInsertIdx = gi;
    }
  }
  if (!hasGeositeCn) {
    rules.splice(cnInsertIdx, 0, 'GEOSITE,cn,DIRECT');
  }
  config.rules = rules;

  // 每个国家：
  //   * 可见 Tab：「🇺🇸 美国」（select，含「🇺🇸 美国·自动」+ 该国全部单节点）
  //   * 隐藏自动：「🇺🇸 美国·自动」（url-test）
  //   * 隐藏防断：「🇺🇸 美国·防断」（fallback，主入口引用：平时锁死手选，挂了兜底到自动）
  var regionGroups = [];
  var regionSubs = [];
  var regionEntries = [];
  for (var rg = 0; rg < regions.length; rg++) {
    if (buckets[rg].length === 0) continue;
    var regionName = regions[rg].name;
    var subAuto = regionName + '·自动';
    var subFallback = regionName + '·防断';
    regionGroups.push({
      name: regionName,
      type: 'select',
      proxies: [subAuto].concat(buckets[rg])
    });
    regionSubs.push(buildFallback(subFallback, [regionName, subAuto]));
    regionSubs.push(buildAuto(subAuto, buckets[rg]));
    regionEntries.push(subFallback);
  }

  var otherGroup = null;
  var otherEntry = null;
  if (others.length > 0) {
    var otherAuto = OTHER + '·自动';
    var otherFallback = OTHER + '·防断';
    otherGroup = {
      name: OTHER,
      type: 'select',
      proxies: [otherAuto].concat(others)
    };
    regionSubs.push(buildFallback(otherFallback, [OTHER, otherAuto]));
    regionSubs.push(buildAuto(otherAuto, others));
    otherEntry = otherFallback;
  }

  var autoGroup = buildAuto(AUTO, names);
  var allGroup = { name: ALL, type: 'select', proxies: names };

  var mainMembers = [AUTO];
  for (var rn = 0; rn < regionEntries.length; rn++) mainMembers.push(regionEntries[rn]);
  if (otherEntry) mainMembers.push(otherEntry);
  mainMembers.push(ALL);
  mainMembers.push('DIRECT');

  var mainGroup = { name: mainName, type: 'select', proxies: mainMembers };

  // 自定义 GLOBAL 组：hidden: true 避免在规则模式下多出 GLOBAL Tab；
  // 全局模式下默认指向主入口（跟着规则模式走），并可直接切到各地区防断组。
  var globalGroup = {
    name: 'GLOBAL',
    type: 'select',
    proxies: [mainName].concat(mainMembers),
    hidden: true
  };

  // Tab 顺序：GLOBAL（全局模式显示时排首位，规则模式隐藏）→ 主入口 → 各国家/地区 →（其他地区）→ 全部节点 → 后台隐藏组
  var built = [globalGroup, mainGroup];
  for (var b2 = 0; b2 < regionGroups.length; b2++) built.push(regionGroups[b2]);
  if (otherGroup) built.push(otherGroup);
  built.push(allGroup);
  built.push(autoGroup);
  for (var b3 = 0; b3 < regionSubs.length; b3++) built.push(regionSubs[b3]);

  config['proxy-groups'] = built;

  if (ANTI_LEAK) {
    // 1) 关闭 IPv6，防止本地宽带/流量原生 IPv6 绕过代理直连泄露
    config.ipv6 = false;
    if (config.tun && typeof config.tun === 'object') {
      config.tun.ipv6 = false;
    }

    // 2) 防 DNS 泄露 + 国内直连加速：
    //    - 国外/默认域名走 fake-ip + 海外 DoH（遵守规则走代理，防 DNS 泄露）
    //    - 国内/私有/直连/节点解析全部用纯 UDP 国内 DNS（223.5.5.5 / 119.29.29.29），
    //      毫秒级响应，避免手机移动网络下国内 DoH TLS 握手卡死导致 DIRECT 连接 0B/s 超时。
    var dnsListen = (config.dns && config.dns.listen) || '0.0.0.0:1053';
    var cnDns = ['223.5.5.5', '119.29.29.29'];
    config.dns = {
      enable: true,
      listen: dnsListen,
      ipv6: false,
      'enhanced-mode': 'fake-ip',
      'fake-ip-range': '198.18.0.1/16',
      'fake-ip-filter': [
        '*.lan',
        '*.local',
        'geosite:private',
        'geosite:cn',
        '+.msftconnecttest.com',
        '+.msftncsi.com',
        'time.*.com',
        'ntp.*.com',
        '+.ntp.org.cn',
        'localhost.ptlogin2.qq.com'
      ],
      'respect-rules': true,
      'default-nameserver': cnDns,
      'proxy-server-nameserver': cnDns,
      'direct-nameserver': cnDns,
      nameserver: [
        'https://1.1.1.1/dns-query',
        'https://8.8.8.8/dns-query'
      ],
      'nameserver-policy': {
        'geosite:cn,private': cnDns
      }
    };

    // 3) 开启 HTTP / TLS 域名嗅探用于规则分流，但不覆盖直连真实目标 IP（避免触发多余二次解析，不动 QUIC）
    config.sniffer = {
      enable: true,
      'parse-pure-ip': true,
      'override-destination': false,
      sniff: {
        HTTP: { ports: [80, '8080-8880'] },
        TLS: { ports: [443, 8443] }
      },
      'skip-domain': ['Mijia Cloud', '+.push.apple.com']
    };
  }

  return config;
}
