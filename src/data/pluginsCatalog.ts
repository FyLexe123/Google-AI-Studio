import { InstalledIntegration, PluginCatalogItem, PluginCategory } from '../types/opencode';

export const PLUGIN_CATEGORIES: Array<{ id: PluginCategory; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'code_git', label: 'Kod & Git' },
  { id: 'docs_search', label: 'Doküman & Arama' },
  { id: 'db_deploy', label: 'Veritabanı & Deploy' },
  { id: 'browser_design', label: 'Tarayıcı & Test' },
  { id: 'memory_productivity', label: 'Hafıza & Üretkenlik' },
  { id: 'custom_mcp', label: 'Özel MCP / API' },
];

export const OFFICIAL_PLUGINS_CATALOG: PluginCatalogItem[] = [
  // 1. KOD & SÜRÜM KONTROLÜ
  {
    id: 'github_sidebar',
    name: 'GitHub & Git Sidebar',
    subtitle: 'Repo, Commit, Issue & Pull Request (PR)',
    description:
      'Repo listeleme, oluşturma, Pull/Push, commit geçmişi, Issue ve Pull Request yönetimi ile dosya indirme.',
    category: 'code_git',
    badge: 'Git & OAuth',
    oauthProvider: 'github',
    oauthButtonLabel: 'GitHub ile Giriş Yap ve Onayla',
    docsHint: 'github.com/settings/developers (OAuth App / Device Flow)',
    configFields: [
      {
        key: 'token',
        label: 'GitHub Personal Access Token (PAT)',
        type: 'password',
        placeholder: 'ghp_... veya github_pat_...',
      },
      {
        key: 'defaultRepo',
        label: 'Varsayılan Repo (sahip/repo)',
        type: 'text',
        placeholder: 'ör. vercel/next.js',
      },
    ],
    defaultTools: [
      {
        name: 'github_ops',
        description:
          'GitHub depolarını listeleme, repo/branch bilgisi, commit geçmişi, issue ve Pull Request okuma veya oluşturma işlemleri yapar.',
        inputSchema: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              description: 'list_repos | get_repo | list_commits | list_issues | create_issue | list_prs',
            },
            repo: { type: 'string', description: 'sahip/repo (boşsa varsayılan repo kullanılır)' },
            title: { type: 'string', description: 'Issue oluştururken başlık' },
            body: { type: 'string', description: 'Issue içeriği' },
          },
          required: ['action'],
        },
      },
    ],
    targetWorkers: ['coder_main', 'coder_fast', 'explorer', 'reviewer', 'runner_usb'],
  },
  {
    id: 'grep_app',
    name: 'Grep.app Kod Arama',
    subtitle: 'Açık kaynak GitHub repolarında anlık kod arama',
    description:
      'Milyonlarca açık kaynak GitHub deposu içinde gerçek kod parçacıkları ve kütüphane kullanım örnekleri arar.',
    category: 'code_git',
    badge: 'Anahtarsız Hazır',
    zeroConfigReady: true,
    configFields: [
      {
        key: 'defaultLanguage',
        label: 'Varsayılan Dil Filtresi (Opsiyonel)',
        type: 'text',
        placeholder: 'TypeScript, Python, Kotlin...',
      },
    ],
    defaultTools: [
      {
        name: 'grep_code_search',
        description:
          'Milyonlarca açık kaynak GitHub reposunda gerçek kod satırları ve kullanım desenleri arar.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Aranacak kod parçası veya API çağrısı' },
            language: { type: 'string', description: 'Opsiyonel programlama dili filtresi (ör. TypeScript)' },
            repo: { type: 'string', description: 'Opsiyonel repo filtresi (ör. facebook/react)' },
          },
          required: ['query'],
        },
      },
    ],
    targetWorkers: ['explorer', 'coder_main', 'coder_fast', 'planner'],
  },
  {
    id: 'sentry_mcp',
    name: 'Sentry Hata İzleme',
    subtitle: 'mcp.sentry.dev · Canlı Stack Trace & Hata Çözümü',
    description:
      'Canlı uygulamadaki Sentry hata kayıtlarını ve stack trace dökümlerini çekip ajana doğrudan hata çözdürür.',
    category: 'code_git',
    badge: 'Observability MCP',
    docsHint: 'mcp.sentry.dev / sentry.io/settings/account/api/auth-tokens/',
    configFields: [
      {
        key: 'mcpUrl',
        label: 'Sentry MCP / API URL',
        type: 'url',
        defaultValue: 'https://mcp.sentry.dev/mcp',
        placeholder: 'https://mcp.sentry.dev/mcp',
      },
      {
        key: 'authToken',
        label: 'Sentry Auth Token',
        type: 'password',
        placeholder: 'sntrys_...',
      },
      {
        key: 'orgProject',
        label: 'Organizasyon / Proje Slug',
        type: 'text',
        placeholder: 'my-org/my-project',
      },
    ],
    defaultTools: [
      {
        name: 'sentry_issues',
        description:
          'Sentry projesindeki son hataları ve stack trace ayrıntılarını çekerek kök neden analizi yapar.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Hata filtresi (ör. is:unresolved)' },
            issueId: { type: 'string', description: 'Detayı alınacak spesifik Sentry issue ID' },
          },
        },
      },
    ],
    targetWorkers: ['reviewer', 'coder_main', 'explorer'],
  },

  // 2. CANLI WEB ARAMA & RESMİ DOKÜMANTASYON
  {
    id: 'context7_docs',
    name: 'Context7 Docs',
    subtitle: 'mcp.context7.com/mcp · Güncel Resmi Dokümantasyon',
    description:
      'Kütüphane ve frameworklerin en güncel resmi API dokümanlarını ve sürüm notlarını doğrudan ajanın bağlamına çeker.',
    category: 'docs_search',
    badge: 'Resmi MCP · Hazır',
    zeroConfigReady: true,
    docsHint: 'https://mcp.context7.com/mcp',
    configFields: [
      {
        key: 'mcpUrl',
        label: 'Context7 MCP Sunucu URL',
        type: 'url',
        defaultValue: 'https://mcp.context7.com/mcp',
        placeholder: 'https://mcp.context7.com/mcp',
      },
      {
        key: 'apiKey',
        label: 'Context7 API Key (Opsiyonel yüksek kota)',
        type: 'password',
        placeholder: 'ctx7sk_... (boş bırakılabilir)',
      },
    ],
    defaultTools: [
      {
        name: 'context7_docs',
        description:
          'Bir kütüphane veya framework (ör. react, nextjs, drizzle-orm, tailwindcss, vite) için güncel resmi dokümantasyon ve kod örneklerini çeker.',
        inputSchema: {
          type: 'object',
          properties: {
            library: { type: 'string', description: 'Kütüphane adı (ör. next.js, tailwindcss, drizzle-orm)' },
            topic: { type: 'string', description: 'Odaklanılacak konu veya API (ör. app router middleware)' },
          },
          required: ['library'],
        },
      },
    ],
    targetWorkers: ['planner', 'explorer', 'coder_main', 'coder_fast', 'reviewer'],
  },
  {
    id: 'web_deep_search',
    name: 'Tavily / Exa / Brave Web Search',
    subtitle: 'Derin Teknik Arama & Sayfa Kazıma (Crawling)',
    description:
      'Gelişmiş arama motoru API (Tavily, Exa veya Brave) ile canlı internet araması ve derin doküman taraması yapar.',
    category: 'docs_search',
    badge: 'Search & Crawl',
    configFields: [
      {
        key: 'provider',
        label: 'Arama Sağlayıcısı',
        type: 'select',
        defaultValue: 'tavily',
        options: [
          { value: 'tavily', label: 'Tavily AI Search' },
          { value: 'exa', label: 'Exa Neural Search' },
          { value: 'brave', label: 'Brave Web Search' },
        ],
      },
      {
        key: 'apiKey',
        label: 'API Anahtarı',
        type: 'password',
        placeholder: 'tvly-... / exa-... / BSA...',
      },
    ],
    defaultTools: [
      {
        name: 'deep_web_search',
        description:
          'Tavily / Exa / Brave üzerinden derin internet araması ve teknik içerik özetlemesi yapar.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Teknik arama sorgusu' },
            includeRawContent: { type: 'boolean', description: 'Tam sayfa içeriğini çek' },
          },
          required: ['query'],
        },
      },
    ],
    targetWorkers: ['planner', 'explorer', 'coder_main', 'coder_fast', 'reviewer'],
  },

  {
    id: 'huggingface_hub',
    name: 'Hugging Face Hub & Models',
    subtitle: 'Model, Dataset & Space Arama / İnceleme',
    description:
      'Hugging Face Hub üzerindeki açık kaynak modelleri, veri setlerini, kartları ve API uç noktalarını OAuth hesabıyla sorgular.',
    category: 'docs_search',
    badge: 'AI Hub · OAuth',
    oauthProvider: 'huggingface',
    oauthButtonLabel: 'Hugging Face ile Giriş Yap ve Onayla',
    docsHint: 'huggingface.co/settings/applications (OAuth)',
    configFields: [
      {
        key: 'apiToken',
        label: 'Hugging Face Access Token (Opsiyonel)',
        type: 'password',
        placeholder: 'hf_...',
      },
      {
        key: 'defaultOwner',
        label: 'Varsayılan Kullanıcı / Organizasyon (Opsiyonel)',
        type: 'text',
        placeholder: 'ör. Qwen veya meta-llama',
      },
    ],
    defaultTools: [
      {
        name: 'huggingface_ops',
        description:
          'Hugging Face Hub üzerinde model, dataset ve Space arar veya model kartı/dosya bilgisini çeker.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', description: 'search_models | get_model | search_datasets | whoami' },
            query: { type: 'string', description: 'Arama terimi veya sahip/model-adı' },
          },
          required: ['action'],
        },
      },
    ],
    targetWorkers: ['explorer', 'planner', 'coder_main'],
  },

  // 3. VERİTABANI, CLOUD & DEPLOY
  {
    id: 'supabase_mcp',
    name: 'Supabase (opencode-supabase)',
    subtitle: 'Tablolar, SQL Sorguları & Edge Functions',
    description:
      'Supabase veritabanı tablolarını okuma, REST/RPC sorguları çalıştırma ve Edge Functions durumunu yönetme.',
    category: 'db_deploy',
    badge: 'Database · OAuth',
    oauthProvider: 'supabase',
    oauthButtonLabel: 'Supabase ile Giriş Yap ve Onayla',
    configFields: [
      {
        key: 'projectUrl',
        label: 'Supabase Project URL',
        type: 'url',
        placeholder: 'https://xxxx.supabase.co',
      },
      {
        key: 'apiKey',
        label: 'Service Role / Anon Key',
        type: 'password',
        placeholder: 'eyJ...',
      },
      {
        key: 'accessToken',
        label: 'Management API Token (Opsiyonel SQL/Functions)',
        type: 'password',
        placeholder: 'sbp_...',
      },
    ],
    defaultTools: [
      {
        name: 'supabase_query',
        description:
          'Supabase tablolarını listeler, satır sorgular veya Edge Function / şema kontrolü yapar.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', description: 'list_tables | select | sql | list_functions' },
            table: { type: 'string', description: 'Hedef tablo adı' },
            query: { type: 'string', description: 'Filtre veya SQL sorgusu' },
          },
          required: ['action'],
        },
      },
    ],
    targetWorkers: ['coder_main', 'explorer', 'runner_usb'],
  },
  {
    id: 'db_connectors',
    name: 'PostgreSQL / SQLite / Firebase',
    subtitle: 'Şema İnceleme & Doğrudan Veri Sorgulama',
    description:
      'PostgreSQL, yerel SQLite veya Firebase Firestore veritabanlarının şemasını inceler ve sorgular çalıştırır.',
    category: 'db_deploy',
    badge: 'SQL & NoSQL',
    configFields: [
      {
        key: 'engine',
        label: 'Veritabanı Türü',
        type: 'select',
        defaultValue: 'postgresql',
        options: [
          { value: 'postgresql', label: 'PostgreSQL' },
          { value: 'sqlite', label: 'SQLite (Yerel / Dosya)' },
          { value: 'firebase', label: 'Firebase Firestore REST' },
        ],
      },
      {
        key: 'connectionString',
        label: 'Bağlantı Adresi / Proje ID',
        type: 'text',
        placeholder: 'postgres://... veya ./dev.db veya firebase-project-id',
      },
      {
        key: 'authSecret',
        label: 'API / Auth Token (Firebase için opsiyonel)',
        type: 'password',
        placeholder: 'Bearer token veya şifre',
      },
    ],
    defaultTools: [
      {
        name: 'db_inspect_query',
        description:
          'Yapılandırılmış PostgreSQL, SQLite veya Firebase veritabanında şema inceleme ve salt-okunur sorgulama yapar.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', description: 'inspect_schema | run_query' },
            sqlOrCollection: { type: 'string', description: 'SQL sorgusu veya Firestore koleksiyon yolu' },
          },
          required: ['action'],
        },
      },
    ],
    targetWorkers: ['coder_main', 'explorer', 'runner_usb'],
  },
  {
    id: 'vercel_cloudflare',
    name: 'Vercel & Cloudflare Deploy',
    subtitle: 'Deploy Logları & Tek Tıkla Canlıya Alma',
    description:
      'Vercel veya Cloudflare Workers/Pages dağıtım loglarını okur ve tek komutla yeni deploy tetikler.',
    category: 'db_deploy',
    badge: 'Cloud · OAuth',
    oauthProvider: 'vercel',
    oauthButtonLabel: 'Vercel ile Giriş Yap ve Onayla',
    configFields: [
      {
        key: 'platform',
        label: 'Deploy Platformu',
        type: 'select',
        defaultValue: 'vercel',
        options: [
          { value: 'vercel', label: 'Vercel' },
          { value: 'cloudflare', label: 'Cloudflare Pages / Workers' },
        ],
      },
      {
        key: 'apiToken',
        label: 'Platform API Token',
        type: 'password',
        placeholder: 'Vercel Token veya Cloudflare API Token',
      },
      {
        key: 'projectId',
        label: 'Proje ID / Account ID',
        type: 'text',
        placeholder: 'prj_... veya cloudflare account/project',
      },
      {
        key: 'deployHookUrl',
        label: 'Deploy Hook URL (Opsiyonel)',
        type: 'url',
        placeholder: 'https://api.vercel.com/v1/integrations/deploy/...',
      },
    ],
    defaultTools: [
      {
        name: 'deploy_ops',
        description:
          'Vercel veya Cloudflare üzerindeki son deploy kayıtlarını/loglarını listeler veya deploy hook tetikler.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', description: 'list_deployments | get_logs | trigger_deploy' },
            deploymentId: { type: 'string', description: 'Logu çekilecek deployment ID' },
          },
          required: ['action'],
        },
      },
    ],
    targetWorkers: ['runner_usb', 'reviewer', 'coder_main'],
  },

  // 4. TARAYICI OTOMASYONU & GÖRSEL TASARIM
  {
    id: 'playwright_devtools',
    name: 'Playwright / Chrome DevTools MCP',
    subtitle: 'Sayfa Açma, DOM Kontrolü & Arayüz Testi',
    description:
      'Web sayfalarını arka planda/uzak MCP veya yerel Playwright köprüsü üzerinden açıp DOM, başlık, bağlantı ve arayüz testleri çalıştırır.',
    category: 'browser_design',
    badge: 'Browser & QA',
    configFields: [
      {
        key: 'mcpUrl',
        label: 'Playwright / DevTools MCP URL (Opsiyonel)',
        type: 'url',
        placeholder: 'https://... veya boş (yerleşik headless fetch + terminal Playwright)',
      },
      {
        key: 'targetBaseUrl',
        label: 'Varsayılan Test URL',
        type: 'url',
        defaultValue: 'http://localhost:3000',
        placeholder: 'https://my-app.vercel.app',
      },
    ],
    defaultTools: [
      {
        name: 'browser_automate',
        description:
          'Belirtilen URL üzerinde arayüz/DOM incelemesi, bağlantı sağlığı, form/element kontrolü veya Playwright test adımı yürütür.',
        inputSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'Test edilecek sayfa URL adresi' },
            action: { type: 'string', description: 'inspect_dom | check_links | run_e2e_check' },
            selector: { type: 'string', description: 'Kontrol edilecek CSS seçici (opsiyonel)' },
          },
          required: ['action'],
        },
      },
    ],
    targetWorkers: ['reviewer', 'coder_main', 'runner_usb'],
  },
  {
    id: 'figma_mcp',
    name: 'Figma MCP',
    subtitle: 'Bileşen, Renk & Ölçüleri Doğrudan Koda Dökme',
    description:
      'Figma tasarım dosyalarındaki frame, bileşen ağacı, renk tokenları ve tipografi ölçülerini okuyarak React/Tailwind koduna çevirir.',
    category: 'browser_design',
    badge: 'Design-to-Code',
    docsHint: 'figma.com -> Account Settings -> Personal access tokens',
    configFields: [
      {
        key: 'accessToken',
        label: 'Figma Personal Access Token',
        type: 'password',
        placeholder: 'figd_...',
      },
      {
        key: 'defaultFileKey',
        label: 'Varsayılan Figma File Key / URL',
        type: 'text',
        placeholder: 'https://www.figma.com/design/FILE_KEY/...',
      },
      {
        key: 'mcpUrl',
        label: 'Uzak Figma MCP URL (Opsiyonel)',
        type: 'url',
        placeholder: 'https://mcp.figma.com/mcp',
      },
    ],
    defaultTools: [
      {
        name: 'figma_inspect',
        description:
          'Figma dosya veya node kimliğinden bileşen yapısını, renk paletini, boyutları ve stil tokenlarını okur.',
        inputSchema: {
          type: 'object',
          properties: {
            fileKey: { type: 'string', description: 'Figma File Key veya tam URL' },
            nodeId: { type: 'string', description: 'Opsiyonel node-id (ör. 12:34)' },
          },
        },
      },
    ],
    targetWorkers: ['coder_main', 'coder_fast', 'planner'],
  },

  // 5. KALICI HAFIZA, BAĞLAM & TAKİP
  {
    id: 'agent_memory',
    name: 'Operator / Agent Memory',
    subtitle: 'Oturumlar Arası Kalıcı Markdown Proje Hafızası',
    description:
      'Mimari kararları, kodlama kurallarını ve proje notlarını Markdown hafıza dosyasında kalıcı tutar; yeni sohbetlerde de hatırlar.',
    category: 'memory_productivity',
    badge: 'Kalıcı Hafıza · Hazır',
    zeroConfigReady: true,
    configFields: [
      {
        key: 'memoryScope',
        label: 'Hafıza Kapsamı',
        type: 'select',
        defaultValue: 'project',
        options: [
          { value: 'project', label: 'Proje Bazlı (MEMORY.md)' },
          { value: 'global', label: 'Tüm Oturumlar (Global)' },
        ],
      },
    ],
    defaultTools: [
      {
        name: 'agent_memory_read',
        description: 'Kayıtlı kalıcı proje hafızasını (MEMORY.md) okur.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'agent_memory_write',
        description:
          'Yeni mimari kararları, kullanıcı tercihlerini ve kalıcı proje kurallarını Markdown hafızasına ekler veya günceller.',
        inputSchema: {
          type: 'object',
          properties: {
            mode: { type: 'string', description: 'append | replace' },
            content: { type: 'string', description: 'Kaydedilecek Markdown notu' },
          },
          required: ['content'],
        },
      },
    ],
    targetWorkers: ['planner', 'explorer', 'coder_main', 'coder_fast', 'reviewer', 'runner_usb'],
  },
  {
    id: 'context_pruning',
    name: 'Dynamic Context Pruning',
    subtitle: 'Eski Araç Çıktılarını Budama & Token Tasarrufu',
    description:
      'Uzun ajan döngülerinde eski ve tekrarlı dosya/terminal çıktılarını otomatik sıkıştırarak bağlam penceresini korur ve maliyeti düşürür.',
    category: 'memory_productivity',
    badge: 'Token Optimizer · Hazır',
    zeroConfigReady: true,
    configFields: [
      {
        key: 'keepRecentTurns',
        label: 'Tam Korunacak Son Adım Sayısı',
        type: 'text',
        defaultValue: '2',
        placeholder: '2',
      },
    ],
    defaultTools: [],
    targetWorkers: ['planner', 'explorer', 'coder_main', 'coder_fast', 'reviewer', 'runner_usb'],
  },
  {
    id: 'issue_trackers',
    name: 'Linear / Notion / Jira',
    subtitle: 'Görev Panosundan İş Çek & Koda Dönüştür',
    description:
      'Linear, Notion veya Jira görev panosundaki açık ticketları okuyup doğrudan kodlama görevine dönüştürür.',
    category: 'memory_productivity',
    badge: 'PM · OAuth',
    oauthProvider: 'linear',
    oauthButtonLabel: 'Tarayıcıdan Giriş Yap ve Onayla',
    configFields: [
      {
        key: 'platform',
        label: 'Platform',
        type: 'select',
        defaultValue: 'linear',
        options: [
          { value: 'linear', label: 'Linear (GraphQL API)' },
          { value: 'notion', label: 'Notion Database API' },
          { value: 'jira', label: 'Jira Cloud REST' },
        ],
      },
      {
        key: 'apiKey',
        label: 'API Key / Bearer Token',
        type: 'password',
        placeholder: 'lin_api_... / secret_... / Jira Token',
      },
      {
        key: 'workspaceTarget',
        label: 'Takım / Database ID / Jira Domain',
        type: 'text',
        placeholder: 'ör. team-key veya yourdomain.atlassian.net',
      },
    ],
    defaultTools: [
      {
        name: 'issue_tracker_sync',
        description:
          'Linear, Notion veya Jira panosundaki açık görevleri listeler veya belirtilen görev kimliğinin detaylarını getirir.',
        inputSchema: {
          type: 'object',
          properties: {
            action: { type: 'string', description: 'list_issues | get_issue' },
            query: { type: 'string', description: 'Arama filtresi veya issue ID' },
          },
          required: ['action'],
        },
      },
    ],
    targetWorkers: ['planner', 'explorer', 'coder_main'],
  },
  {
    id: 'notify_chat',
    name: 'Telegram / Discord Bildirim & Kontrol',
    subtitle: 'Görev Bitişi & Onay Bildirimi Gönderme',
    description:
      'Uzun süren ajan görevleri tamamlandığında veya model değişikliği/onay gerektiğinde Telegram veya Discord kanalına anlık özet gönderir.',
    category: 'memory_productivity',
    badge: 'Mobile Alerts',
    configFields: [
      {
        key: 'channelType',
        label: 'Kanal Türü',
        type: 'select',
        defaultValue: 'discord',
        options: [
          { value: 'discord', label: 'Discord Webhook' },
          { value: 'telegram', label: 'Telegram Bot API' },
        ],
      },
      {
        key: 'webhookOrToken',
        label: 'Discord Webhook URL veya Telegram Bot Token',
        type: 'password',
        placeholder: 'https://discord.com/api/webhooks/... veya 123456:ABC...',
      },
      {
        key: 'telegramChatId',
        label: 'Telegram Chat ID (yalnızca Telegram için)',
        type: 'text',
        placeholder: '-1001234567890 veya 987654321',
      },
    ],
    defaultTools: [
      {
        name: 'notify_webhook',
        description:
          'Bağlı Telegram veya Discord kanalına görev özeti, durum bildirimi veya çıktı mesajı gönderir.',
        inputSchema: {
          type: 'object',
          properties: {
            message: { type: 'string', description: 'Gönderilecek bildirim metni' },
          },
          required: ['message'],
        },
      },
    ],
    targetWorkers: ['runner_usb', 'reviewer', 'coder_main'],
  },
];

export const DEFAULT_PROJECT_MEMORY_MD = `# Proje Hafızası (Operator Memory)

- Uygulama dili varsayılan olarak Türkçe'dir.
- Yeni özelliklerde tip güvenliği (\`tsc --noEmit\`) ve derleme doğrulaması yapılmalıdır.
`;

export function buildInitialInstalledIntegrations(): InstalledIntegration[] {
  return OFFICIAL_PLUGINS_CATALOG.map((item) => ({
    id: item.id,
    catalogId: item.id,
    name: item.name,
    description: item.description,
    category: item.category,
    kind: 'catalog',
    connected: false,
    config: Object.fromEntries(
      item.configFields.map((f) => [f.key, f.defaultValue ?? ''])
    ),
    tools: item.defaultTools,
    targetWorkers: item.targetWorkers,
  }));
}
