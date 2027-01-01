# Build with this folder as the context: docker build api
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
# Packages first, so that a code change does not download them again.
COPY Drift.Api.csproj .
RUN dotnet restore
COPY . .
RUN dotnet publish --no-restore -c Release -o /app

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
# The image listens on port 8080. This is its built-in user without root rights.
USER $APP_UID
ENTRYPOINT ["dotnet", "Drift.Api.dll"]
