// Everything on Azure's free tiers:
//   App Service F1 (Linux)          free forever: 60 CPU-min/day, 1 GB RAM, sleeps when idle
//   Azure SQL Database free offer   free forever: 100k vCore-seconds + 32 GB per month, auto-pauses when used up
//   Application Insights            pay-per-GB with 5 GB/month free; capped below that here
// Deploy: az deployment group create -g <rg> -f infra/main.bicep -p sqlAdminPassword=... adminEmail=... adminPassword=...

@description('Base name for every resource. Lowercase letters and digits.')
param name string = 'bloodconnect'

param location string = resourceGroup().location

@description('The Azure SQL free offer is not available in every region; override if deployment says so.')
param sqlLocation string = location

@description('The free (F1) App Service quota is 0 in some regions on new subscriptions; put the website where it is allowed.')
param webLocation string = location

param sqlAdminLogin string = 'bcadmin'

@secure()
param sqlAdminPassword string

@description('First BloodConnect admin account, created on startup if missing.')
param adminEmail string

@secure()
param adminPassword string

@description('SMTP relay for confirmation and password reset emails (Azure Communication Services, Outlook, Gmail...). Leave empty to run without email: donors are then not asked to confirm.')
param smtpHost string = ''
param smtpPort int = 587
param smtpUser string = ''
@secure()
param smtpPassword string = ''
@description('Sender address for emails, e.g. BloodConnect <noreply@yourdomain>.')
param emailFrom string = ''

var suffix = uniqueString(resourceGroup().id)
var siteName = '${name}-${suffix}'

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${name}-logs-${suffix}'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
    workspaceCapping: { dailyQuotaGb: json('0.1') } // ~3 GB/month, inside the 5 GB free allowance
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${name}-insights-${suffix}'
  location: location
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logs.id
  }
}

resource sql 'Microsoft.Sql/servers@2023-08-01' = {
  name: '${name}-sql-${suffix}'
  location: sqlLocation
  properties: {
    administratorLogin: sqlAdminLogin
    administratorLoginPassword: sqlAdminPassword
    minimalTlsVersion: '1.2'
    publicNetworkAccess: 'Enabled'
  }
}

// 0.0.0.0 means "Azure services only" (the free App Service tier has no VNet integration).
resource allowAzure 'Microsoft.Sql/servers/firewallRules@2023-08-01' = {
  parent: sql
  name: 'AllowAzureServices'
  properties: { startIpAddress: '0.0.0.0', endIpAddress: '0.0.0.0' }
}

resource db 'Microsoft.Sql/servers/databases@2023-08-01' = {
  parent: sql
  name: 'BloodConnect'
  location: sqlLocation
  sku: { name: 'GP_S_Gen5_2', tier: 'GeneralPurpose', family: 'Gen5', capacity: 2 }
  properties: {
    useFreeLimit: true
    freeLimitExhaustionBehavior: 'AutoPause' // never bills: pauses until next month instead
    autoPauseDelay: 60
    minCapacity: json('0.5')
    maxSizeBytes: 34359738368 // 32 GB, the free offer's limit
  }
}

resource plan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: '${name}-plan-${suffix}'
  location: webLocation
  kind: 'linux'
  sku: { name: 'F1', tier: 'Free' }
  properties: { reserved: true }
}

resource web 'Microsoft.Web/sites@2024-04-01' = {
  name: siteName
  location: webLocation
  kind: 'app,linux'
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      linuxFxVersion: 'DOTNETCORE|10.0'
      webSocketsEnabled: true // SignalR; the free tier allows a few concurrent sockets, then SignalR falls back to long polling
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      http20Enabled: true
      appSettings: [
        // No ASPNETCORE_FORWARDEDHEADERS_ENABLED: Program.cs already reads the front end's forwarded headers, and a
        // second pass would take the client's own X-Forwarded-For entry as its IP and bypass the rate limits.
        { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString }
        { name: 'ApplicationInsightsAgent_EXTENSION_VERSION', value: '~3' } // codeless monitoring, no SDK in the app
        { name: 'Admin__Email', value: adminEmail }
        { name: 'Admin__Password', value: adminPassword }
        { name: 'App__BaseUrl', value: 'https://${siteName}.azurewebsites.net' } // links in emails
        // Confirmation is only enforced when email can actually be sent.
        { name: 'Email__RequireConfirmed', value: empty(smtpHost) ? 'false' : 'true' }
        { name: 'Email__From', value: emailFrom }
        { name: 'Email__Smtp__Host', value: smtpHost }
        { name: 'Email__Smtp__Port', value: string(smtpPort) }
        { name: 'Email__Smtp__User', value: smtpUser }
        { name: 'Email__Smtp__Password', value: smtpPassword }
      ]
      connectionStrings: [
        {
          name: 'Default' // read by the app as ConnectionStrings:Default
          type: 'SQLAzure'
          connectionString: 'Server=tcp:${sql.properties.fullyQualifiedDomainName},1433;Database=${db.name};User ID=${sqlAdminLogin};Password=${sqlAdminPassword};Encrypt=True;Connect Timeout=60'
        }
      ]
    }
  }
}

output webAppName string = web.name
output url string = 'https://${web.properties.defaultHostName}'
