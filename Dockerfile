# One image: the React build is served by ASP.NET Core from wwwroot (same origin, so cookie auth needs no CORS).

FROM node:24-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --ignore-scripts
COPY web/ ./
RUN npx tsc --noEmit && npx vite build --outDir /wwwroot --emptyOutDir

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY src/BloodConnect.Api/BloodConnect.Api.csproj src/BloodConnect.Api/
RUN dotnet restore src/BloodConnect.Api/BloodConnect.Api.csproj
COPY src/ src/
COPY --from=web /wwwroot src/BloodConnect.Api/wwwroot
RUN dotnet publish src/BloodConnect.Api -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=api /app .
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "BloodConnect.Api.dll"]
