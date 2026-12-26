from pydantic import BaseModel, Field


class WeatherPlace(BaseModel):
    name: str
    region: str = Field(description="The region and country, to tell places of one name apart")
    lat: float
    lon: float


class CurrentWeather(BaseModel):
    temperature: float = Field(description="°C")
    apparent: float = Field(description="°C")
    code: int = Field(description="WMO weather code")
    is_day: bool


class WeatherDay(BaseModel):
    date: str = Field(description="YYYY-MM-DD at the place")
    code: int
    low: float
    high: float


class Weather(BaseModel):
    current: CurrentWeather
    days: list[WeatherDay] = Field(description="Today at the place and the next five days")
    fetched_at: int = Field(description="When the server asked the weather service, in ms")
